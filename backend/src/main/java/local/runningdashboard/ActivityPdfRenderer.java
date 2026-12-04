package local.runningdashboard;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import java.io.FilterOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.ZoneId;
import java.util.Arrays;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.function.Supplier;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.util.FileSystemUtils;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.cfg.DateTimeFeature;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.core.JacksonException;

@Service
class ActivityPdfRenderer {
    private static final Logger LOG = LoggerFactory.getLogger(ActivityPdfRenderer.class);
    private static final long MAX_INPUT_BYTES = 32L * 1024 * 1024;
    private static final long MAX_PDF_BYTES = 16L * 1024 * 1024;
    private static final byte[] PDF_HEADER = "%PDF-".getBytes(StandardCharsets.US_ASCII);
    private static final JsonMapper JSON = JsonMapper.builder()
            .disable(DateTimeFeature.WRITE_DATES_AS_TIMESTAMPS)
            .addMixIn(ActivityController.ActivityRecord.class, WithoutCoordinates.class)
            .build();

    @JsonIgnoreProperties({"latitude", "longitude"})
    private interface WithoutCoordinates {}

    private final Semaphore renderSlot = new Semaphore(1);
    private final String node;
    private final Path script;
    private final Path browsers;
    private final String chromium;
    private final Duration timeout;

    ActivityPdfRenderer(@Value("${running-dashboard.pdf.node}") String node,
                        @Value("${running-dashboard.pdf.script}") Path script,
                        @Value("${running-dashboard.pdf.browsers}") Path browsers,
                        @Value("${running-dashboard.pdf.chromium}") String chromium,
                        @Value("${running-dashboard.pdf.timeout}") Duration timeout) {
        this.node = node;
        this.script = script.toAbsolutePath().normalize();
        this.browsers = browsers.toAbsolutePath().normalize();
        this.chromium = chromium;
        this.timeout = timeout;
    }

    Pdf render(Supplier<ActivityController.ActivityDetail> load, ZoneId zone, String sort, String direction) {
        if (!renderSlot.tryAcquire()) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "PDF renderer is busy");
        }
        long deadline = System.nanoTime() + timeout.toNanos();
        try {
            var detail = load.get();
            return new Pdf(filename(detail.activity(), zone), renderDocument(detail, zone, sort, direction, deadline));
        } finally {
            renderSlot.release();
        }
    }

    static String filename(ActivityController.ActivitySummary activity, ZoneId zone) {
        var date = activity.startTime().atZone(zone).toLocalDate();
        double meters = activity.distanceMeters() == null ? 0 : activity.distanceMeters();
        long kilometers = (long) Math.floor(Math.max(0, meters) / 1000);
        return "training_" + date + "_" + kilometers + "km.pdf";
    }

    private byte[] renderDocument(ActivityController.ActivityDetail detail, ZoneId zone, String sort, String direction, long deadline) {
        Path scratch = null;
        Process worker = null;
        try {
            scratch = Files.createTempDirectory("activity-pdf-");
            Path input = scratch.resolve("input.json");
            Path output = scratch.resolve("output.pdf");
            writeInput(input, detail);
            ProcessBuilder command = new ProcessBuilder(node, "--max-old-space-size=128", script.toString(), zone.getId(), sort, direction)
                    .redirectInput(input.toFile())
                    .redirectOutput(output.toFile())
                    .redirectError(ProcessBuilder.Redirect.DISCARD);
            command.environment().clear();
            command.environment().put("PATH", System.getenv().getOrDefault("PATH", "/usr/bin:/bin"));
            command.environment().put("HOME", scratch.toString());
            command.environment().put("TMPDIR", scratch.toString());
            command.environment().put("PLAYWRIGHT_BROWSERS_PATH", browsers.toString());
            command.environment().put("PDF_CHROMIUM_EXECUTABLE", chromium);
            if (System.nanoTime() >= deadline) throw timedOut();
            worker = command.start();
            if (!worker.waitFor(deadline - System.nanoTime(), TimeUnit.NANOSECONDS) || worker.exitValue() == 2) throw timedOut();
            if (worker.exitValue() != 0 || Files.size(output) > MAX_PDF_BYTES) {
                throw unavailable();
            }
            byte[] result = Files.readAllBytes(output);
            if (!Arrays.equals(PDF_HEADER, Arrays.copyOf(result, PDF_HEADER.length))) throw unavailable();
            return result;
        } catch (IOException e) {
            throw unavailable();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw unavailable();
        } finally {
            if (worker != null && worker.isAlive()) {
                var children = worker.descendants().toList();
                worker.destroy();
                try {
                    if (!worker.waitFor(1, TimeUnit.SECONDS)) worker.destroyForcibly();
                } catch (InterruptedException e) {
                    worker.destroyForcibly();
                    Thread.currentThread().interrupt();
                } finally {
                    children.reversed().forEach(ProcessHandle::destroyForcibly);
                }
            }
            if (scratch != null) {
                try {
                    FileSystemUtils.deleteRecursively(scratch);
                } catch (IOException e) {
                    LOG.warn("Could not remove temporary PDF render files");
                }
            }
        }
    }

    private static void writeInput(Path path, ActivityController.ActivityDetail detail) throws IOException {
        try (var stream = new FilterOutputStream(Files.newOutputStream(path)) {
            private long remaining = MAX_INPUT_BYTES;

            @Override
            public void write(int value) throws IOException {
                reserve(1);
                out.write(value);
            }

            @Override
            public void write(byte[] bytes, int offset, int length) throws IOException {
                reserve(length);
                out.write(bytes, offset, length);
            }

            private void reserve(int length) {
                if (length > remaining) {
                    throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_CONTENT, "Activity exceeds the PDF size limit");
                }
                remaining -= length;
            }
        }) {
            JSON.writeValue(stream, detail);
        } catch (JacksonException e) {
            if (e.getCause() instanceof ResponseStatusException limit) throw limit;
            throw unavailable();
        }
    }

    private static ResponseStatusException unavailable() {
        LOG.warn("PDF renderer failed; check the Chromium installation and sandbox configuration");
        return new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "PDF rendering unavailable");
    }

    private static ResponseStatusException timedOut() {
        return new ResponseStatusException(HttpStatus.GATEWAY_TIMEOUT, "PDF rendering timed out");
    }

    record Pdf(String filename, byte[] bytes) {}
}
