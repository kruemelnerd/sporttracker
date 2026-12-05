package local.runningdashboard;

import java.sql.Timestamp;
import java.io.IOException;
import java.io.InputStream;
import java.time.Instant;
import java.time.ZoneId;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Set;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.http.HttpStatus;
import org.springframework.http.CacheControl;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.context.event.EventListener;

@RestController
public class ActivityController {
    private static final int PDF_MAX_RECORDS = 80_000;
    private static final int PDF_MAX_ROWS = 4_000;
    private static final Set<String> WORKOUT_SORTS = Set.of("execution", "step", "duration", "distance", "pace");
    private final JdbcTemplate jdbc;
    private final GarminFitFixtureAdapter adapter;
    private final Path dataDirectory;
    private final ActivityPdfRenderer pdfRenderer;
    private final ActivityPdfCache pdfCache;
    private final ZoneId displayZone;
    private final TransactionTemplate pdfRead;

    public ActivityController(JdbcTemplate jdbc, GarminFitFixtureAdapter adapter,
                              @Value("${running-dashboard.data-directory}") String dataDirectory,
                              ActivityPdfRenderer pdfRenderer,
                              ActivityPdfCache pdfCache,
                              PlatformTransactionManager transactions,
                              @Value("${running-dashboard.display-timezone}") ZoneId displayZone) {
        this.jdbc = jdbc;
        this.adapter = adapter;
        this.dataDirectory = Path.of(dataDirectory).toAbsolutePath().normalize();
        this.pdfRenderer = pdfRenderer;
        this.pdfCache = pdfCache;
        this.displayZone = displayZone;
        this.pdfRead = new TransactionTemplate(transactions);
        this.pdfRead.setReadOnly(true);
        this.pdfRead.setTimeout(5);
    }

    @PostMapping("/api/activities/{id}/pdf")
    ResponseEntity<byte[]> activityPdf(@PathVariable long id, @RequestParam(required = false) String timeZone,
                                       @RequestParam(defaultValue = "execution") String sort,
                                       @RequestParam(defaultValue = "asc") String direction,
                                       @RequestHeader(name = "X-Pacebase-PDF", required = false) String pdfRequest,
                                       @RequestHeader(name = "Sec-Fetch-Site", required = false) String fetchSite) {
        // A non-simple request header also protects local HTTP where Fetch Metadata can be absent.
        if (!"1".equals(pdfRequest) || "cross-site".equals(fetchSite) || "same-site".equals(fetchSite)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
        if (timeZone != null && !ZoneId.getAvailableZoneIds().contains(timeZone)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid activity time zone");
        }
        if (!WORKOUT_SORTS.contains(sort) || !Set.of("asc", "desc").contains(direction)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid workout order");
        }
        var zone = timeZone == null ? displayZone : ZoneId.of(timeZone);
        java.util.function.Supplier<ActivityPdfRenderer.Pdf> render =
                () -> pdfRenderer.render(() -> pdfRead.execute(status -> loadActivity(id, true)), zone, sort, direction);
        boolean cacheable = zone.equals(displayZone) && "execution".equals(sort) && "asc".equals(direction);
        if (cacheable && !Boolean.TRUE.equals(jdbc.queryForObject("SELECT EXISTS (SELECT 1 FROM activity WHERE id = ?)", Boolean.class, id)))
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        var pdf = cacheable ? pdfCache.get(id, render) : pdfCache.renderUncached(id, render);
        return ResponseEntity.ok().contentType(MediaType.APPLICATION_PDF).cacheControl(CacheControl.noStore())
                .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename(pdf.filename()).build().toString())
                .body(pdf.bytes());
    }

    @EventListener
    void activityPdfChanged(ActivityPdfChanged event) {
        pdfCache.invalidate(event.activityId());
        if (!event.deleted()) {
            pdfCache.prewarm(event.activityId(), () -> pdfRenderer.render(
                    () -> pdfRead.execute(status -> loadActivity(event.activityId(), true)),
                    displayZone, "execution", "asc"));
        }
    }

    @GetMapping("/api/activities")
    List<ActivitySummary> activities(@RequestParam Instant from) {
        return jdbc.query(
                "SELECT id, sport, sub_sport, start_time, elapsed_seconds, distance_meters, average_heart_rate, ascent_meters, garmin_workout_feel, garmin_perceived_effort FROM activity WHERE sport = 'running' AND start_time >= ? AND start_time <= CURRENT_TIMESTAMP ORDER BY start_time DESC",
                (result, row) -> new ActivitySummary(result.getLong("id"), result.getString("sport"), result.getString("sub_sport"),
                        result.getTimestamp("start_time").toInstant(), result.getObject("elapsed_seconds", Double.class),
                        result.getObject("distance_meters", Double.class), result.getObject("average_heart_rate", Integer.class),
                        result.getObject("ascent_meters", Double.class), result.getObject("garmin_workout_feel", Integer.class),
                        result.getObject("garmin_perceived_effort", Integer.class)), Timestamp.from(from));
    }

    @GetMapping("/api/activities/{id}")
    ActivityDetail activity(@PathVariable long id) {
        return loadActivity(id, false);
    }

    private ActivityDetail loadActivity(long id, boolean forPdf) {
        List<ActivityDetail> activities = jdbc.query(
                "SELECT id, sport, sub_sport, start_time, elapsed_seconds, moving_seconds, distance_meters, average_speed_mps, average_heart_rate, maximum_heart_rate, average_cadence, ascent_meters, calories, garmin_activity_name, garmin_average_speed_mps, garmin_training_effect, garmin_anaerobic_training_effect, garmin_activity_training_load, garmin_workout_feel, garmin_perceived_effort FROM activity WHERE id = ?",
                (result, row) -> new ActivityDetail(new ActivitySummary(result.getLong("id"), result.getString("sport"), result.getString("sub_sport"), result.getTimestamp("start_time").toInstant(), result.getObject("elapsed_seconds", Double.class), result.getObject("distance_meters", Double.class), result.getObject("average_heart_rate", Integer.class), result.getObject("ascent_meters", Double.class), result.getObject("garmin_workout_feel", Integer.class), result.getObject("garmin_perceived_effort", Integer.class)), result.getObject("moving_seconds", Double.class), result.getObject("average_speed_mps", Double.class), result.getObject("maximum_heart_rate", Integer.class), result.getObject("average_cadence", Integer.class), result.getObject("calories", Integer.class), new GarminTrainingMetrics(result.getObject("garmin_training_effect", Double.class), result.getObject("garmin_anaerobic_training_effect", Double.class), result.getObject("garmin_activity_training_load", Double.class)), new GarminActivityMetrics(result.getString("garmin_activity_name"), result.getObject("garmin_average_speed_mps", Double.class)), new GarminSelfAssessment(result.getObject("garmin_workout_feel", Integer.class), result.getObject("garmin_perceived_effort", Integer.class)), List.of(), List.of(), List.of(), List.of()), id);
        if (activities.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        ActivityDetail activity = activities.getFirst();
        int recordLimit = forPdf ? PDF_MAX_RECORDS + 1 : Integer.MAX_VALUE;
        int rowLimit = forPdf ? PDF_MAX_ROWS + 1 : Integer.MAX_VALUE;
        List<ActivityRecord> records = records(id, recordLimit);
        if (records.size() == recordLimit) throw oversizedPdf();
        if (records.stream().anyMatch(record -> record.altitudeMeters() == null)) {
            var decoded = decodeMissingSeries(id, records);
            if (!decoded.isEmpty()) {
                if (forPdf) {
                    var restored = new java.util.ArrayList<ActivityRecord>(records.size());
                    for (int index = 0; index < records.size(); index++) {
                        restored.add(records.get(index).supplementFrom(decoded.get(index)));
                    }
                    records = restored;
                } else {
                    restoreMissingSeries(id, decoded);
                    records = records(id, recordLimit);
                }
            }
        }
        List<Lap> laps = jdbc.query("SELECT lap_number, duration_seconds, distance_meters, average_speed_mps, average_heart_rate, average_cadence, ascent_meters, descent_meters, workout_step_index, repetition_number, start_elapsed_seconds, end_elapsed_seconds, start_distance_meters, end_distance_meters FROM lap WHERE activity_id = ? ORDER BY lap_number LIMIT ?",
                (result, row) -> new Lap(result.getInt("lap_number"), result.getObject("duration_seconds", Double.class),
                        result.getObject("distance_meters", Double.class), result.getObject("average_speed_mps", Double.class),
                        result.getObject("average_heart_rate", Integer.class), result.getObject("average_cadence", Integer.class),
                        result.getObject("ascent_meters", Double.class), result.getObject("descent_meters", Double.class),
                        result.getObject("workout_step_index", Integer.class), result.getObject("repetition_number", Integer.class),
                        result.getObject("start_elapsed_seconds", Double.class), result.getObject("end_elapsed_seconds", Double.class),
                        result.getObject("start_distance_meters", Double.class), result.getObject("end_distance_meters", Double.class)), id, rowLimit);
        List<WorkoutStep> workoutSteps = jdbc.query("SELECT step_index, step_name, duration_type, planned_duration_seconds, planned_distance_meters, repeat_from_step_index, repeat_count, intensity, target_type, target_zone, target_low, target_high, target_unit FROM activity_workout_step WHERE activity_id = ? ORDER BY step_index LIMIT ?",
                (result, row) -> new WorkoutStep(result.getInt("step_index"), result.getString("step_name"),
                        result.getString("duration_type"), result.getObject("planned_duration_seconds", Double.class),
                        result.getObject("planned_distance_meters", Double.class),
                        result.getObject("repeat_from_step_index", Integer.class), result.getObject("repeat_count", Integer.class),
                        result.getString("intensity"), result.getString("target_type"),
                        result.getObject("target_zone", Integer.class), result.getObject("target_low", Double.class),
                        result.getObject("target_high", Double.class), result.getString("target_unit")), id, rowLimit);
        List<Pause> pauses = jdbc.query("SELECT start_elapsed_seconds, end_elapsed_seconds FROM activity_pause WHERE activity_id = ? ORDER BY pause_number LIMIT ?",
                (result, row) -> new Pause(result.getDouble("start_elapsed_seconds"), result.getDouble("end_elapsed_seconds")), id, rowLimit);
        if (laps.size() == rowLimit || workoutSteps.size() == rowLimit || pauses.size() == rowLimit) throw oversizedPdf();
        return new ActivityDetail(activity.activity(), activity.movingSeconds(), activity.averageSpeedMetersPerSecond(), activity.maximumHeartRate(), activity.averageCadence(), activity.calories(), activity.garminTrainingMetrics(), activity.garminActivityMetrics(), activity.selfAssessment(), records, laps, workoutSteps, pauses);
    }

    private static ResponseStatusException oversizedPdf() {
        return new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT, "Activity exceeds the PDF size limit");
    }

    private List<ActivityRecord> records(long activityId, int limit) {
        return jdbc.query("SELECT elapsed_seconds, distance_meters, latitude, longitude, altitude_meters, speed_mps, heart_rate, cadence, step_length_m, vertical_oscillation_cm, vertical_ratio_percent, ground_contact_time_ms, ground_contact_balance_percent, temperature_celsius, power_watts FROM activity_record WHERE activity_id = ? ORDER BY record_index LIMIT ?",
                (result, row) -> new ActivityRecord(result.getObject("elapsed_seconds", Double.class),
                        result.getObject("distance_meters", Double.class), result.getObject("latitude", Double.class),
                        result.getObject("longitude", Double.class), result.getObject("altitude_meters", Double.class),
                        result.getObject("speed_mps", Double.class), result.getObject("heart_rate", Integer.class),
                        result.getObject("cadence", Integer.class), result.getObject("step_length_m", Double.class),
                        result.getObject("vertical_oscillation_cm", Double.class), result.getObject("vertical_ratio_percent", Double.class),
                        result.getObject("ground_contact_time_ms", Double.class),
                        result.getObject("ground_contact_balance_percent", Double.class),
                        result.getObject("temperature_celsius", Double.class), result.getObject("power_watts", Double.class)), activityId, limit);
    }

    private List<GarminFitFixtureAdapter.DecodedRecord> decodeMissingSeries(long activityId, List<ActivityRecord> persisted) {
        List<String> paths = jdbc.query("SELECT original_path FROM import_file WHERE activity_id = ? AND original_path IS NOT NULL ORDER BY imported_at DESC LIMIT 1",
                (result, row) -> result.getString(1), activityId);
        if (paths.isEmpty()) return List.of();
        Path original = dataDirectory.resolve(paths.getFirst()).normalize();
        if (!original.startsWith(dataDirectory) || !Files.isRegularFile(original)) return List.of();
        try (InputStream input = Files.newInputStream(original)) {
            List<GarminFitFixtureAdapter.DecodedRecord> decoded = adapter.decode(input).records();
            if (decoded.size() != persisted.size()) return List.of();
            for (int index = 0; index < decoded.size(); index++) {
                var source = decoded.get(index);
                var stored = persisted.get(index);
                if (!same(source.distanceMeters(), stored.distanceMeters()) || !same(source.elapsedSeconds(), stored.elapsedSeconds())) return List.of();
            }
            return decoded;
        } catch (IOException ignored) {
            // Original FIT is optional; detail metrics remain available from persisted data.
            return List.of();
        }
    }

    private void restoreMissingSeries(long activityId, List<GarminFitFixtureAdapter.DecodedRecord> decoded) {
        List<Object[]> updates = new java.util.ArrayList<>();
        for (int index = 0; index < decoded.size(); index++) {
            var source = decoded.get(index);
            updates.add(new Object[] { source.altitudeMeters(), source.speedMetersPerSecond(), source.stepLengthMeters(),
                    source.verticalOscillationCentimeters(), source.verticalRatioPercent(),
                    source.groundContactTimeMilliseconds(), source.groundContactBalancePercent(),
                    source.temperatureCelsius(), source.powerWatts(), activityId, index });
        }
        jdbc.batchUpdate("UPDATE activity_record SET altitude_meters = COALESCE(altitude_meters, ?), speed_mps = COALESCE(speed_mps, ?), step_length_m = COALESCE(step_length_m, ?), vertical_oscillation_cm = COALESCE(vertical_oscillation_cm, ?), vertical_ratio_percent = COALESCE(vertical_ratio_percent, ?), ground_contact_time_ms = COALESCE(ground_contact_time_ms, ?), ground_contact_balance_percent = COALESCE(ground_contact_balance_percent, ?), temperature_celsius = COALESCE(temperature_celsius, ?), power_watts = COALESCE(power_watts, ?) WHERE activity_id = ? AND record_index = ?", updates);
    }

    private static boolean same(Double left, Double right) {
        return left == null ? right == null : right != null && Math.abs(left - right) < 0.001;
    }

    public record ActivitySummary(long id, String sport, String subSport, Instant startTime, Double elapsedSeconds,
                                  Double distanceMeters, Integer averageHeartRate, Double ascentMeters,
                                  Integer garminWorkoutFeel, Integer garminPerceivedEffort) {
        ActivitySummary(long id, String sport, String subSport, Instant startTime, Double elapsedSeconds,
                        Double distanceMeters, Integer averageHeartRate, Double ascentMeters) {
            this(id, sport, subSport, startTime, elapsedSeconds, distanceMeters, averageHeartRate, ascentMeters, null, null);
        }
    }
    public record ActivityRecord(Double elapsedSeconds, Double distanceMeters, Double latitude, Double longitude,
                                 Double altitudeMeters, Double speedMetersPerSecond, Integer heartRate, Integer cadence,
                                 Double stepLengthMeters, Double verticalOscillationCentimeters,
                                 Double verticalRatioPercent, Double groundContactTimeMilliseconds,
                                 Double groundContactBalancePercent, Double temperatureCelsius, Double powerWatts) {
        ActivityRecord supplementFrom(GarminFitFixtureAdapter.DecodedRecord source) {
            return new ActivityRecord(elapsedSeconds, distanceMeters, latitude, longitude,
                    altitudeMeters == null ? source.altitudeMeters() : altitudeMeters,
                    speedMetersPerSecond == null ? source.speedMetersPerSecond() : speedMetersPerSecond,
                    heartRate, cadence,
                    stepLengthMeters == null ? source.stepLengthMeters() : stepLengthMeters,
                    verticalOscillationCentimeters == null ? source.verticalOscillationCentimeters() : verticalOscillationCentimeters,
                    verticalRatioPercent == null ? source.verticalRatioPercent() : verticalRatioPercent,
                    groundContactTimeMilliseconds == null ? source.groundContactTimeMilliseconds() : groundContactTimeMilliseconds,
                    groundContactBalancePercent == null ? source.groundContactBalancePercent() : groundContactBalancePercent,
                    temperatureCelsius == null ? source.temperatureCelsius() : temperatureCelsius,
                    powerWatts == null ? source.powerWatts() : powerWatts);
        }
    }
    public record Lap(int lapNumber, Double durationSeconds, Double distanceMeters, Double averageSpeedMetersPerSecond,
                      Integer averageHeartRate, Integer averageCadence, Double ascentMeters, Double descentMeters,
                      Integer workoutStepIndex, Integer repetitionNumber, Double startElapsedSeconds,
                      Double endElapsedSeconds, Double startDistanceMeters, Double endDistanceMeters) { }
    public record WorkoutStep(int stepIndex, String name, String durationType, Double plannedDurationSeconds,
                              Double plannedDistanceMeters, Integer repeatFromStepIndex, Integer repeatCount,
                              String intensity, String targetType, Integer targetZone, Double targetLow,
                              Double targetHigh, String targetUnit) { }
    public record Pause(Double startElapsedSeconds, Double endElapsedSeconds) { }
    public record GarminTrainingMetrics(Double aerobicTrainingEffect, Double anaerobicTrainingEffect, Double trainingLoad) { }
    public record GarminActivityMetrics(String activityName, Double averageSpeedMetersPerSecond) { }
    public record GarminSelfAssessment(Integer feel, Integer perceivedEffort) { }
    public record ActivityDetail(ActivitySummary activity, Double movingSeconds, Double averageSpeedMetersPerSecond,
                                 Integer maximumHeartRate, Integer averageCadence, Integer calories, GarminTrainingMetrics garminTrainingMetrics,
                                  GarminActivityMetrics garminActivityMetrics, GarminSelfAssessment selfAssessment,
                                  List<ActivityRecord> records, List<Lap> laps,
                                  List<WorkoutStep> workoutSteps, List<Pause> pauses) {
        ActivityDetail(ActivitySummary activity, Double movingSeconds, Double averageSpeedMetersPerSecond,
                       Integer maximumHeartRate, Integer averageCadence, Integer calories) {
            this(activity, movingSeconds, averageSpeedMetersPerSecond, maximumHeartRate, averageCadence, calories, null, null, null, List.of(), List.of(), List.of(), List.of());
        }
    }
}
