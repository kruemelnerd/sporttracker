package local.runningdashboard;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.PosixFilePermissions;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

class ActivityPdfRendererTests {
    private static final ZoneId BERLIN = ZoneId.of("Europe/Berlin");
    private static final ActivityController.ActivitySummary SUMMARY = new ActivityController.ActivitySummary(
            4, "running", null, Instant.parse("2026-12-03T23:30:00Z"), 3600d, 10999.9, null, null);
    private static final ActivityController.ActivityDetail DETAIL = new ActivityController.ActivityDetail(
            SUMMARY, null, null, null, null, null, null,
            new ActivityController.GarminActivityMetrics("Lauf  <und>  Übung", null),
            null,
            List.of(new ActivityController.ActivityRecord(0d, 0d, 48.1234, 11.9876, 40d, null,
                    null, null, null, null, null, null, null, null, null)),
            List.of(), List.of(), List.of());

    @TempDir
    Path directory;

    @Test
    void rendersWithLocalDateAndWholeKilometersAndWithoutCoordinates() throws Exception {
        var renderer = renderer("""
                input=$(cat)
                case "$input" in *latitude*|*longitude*) exit 1 ;; esac
                printf '%s' "$input" | grep -q 'Lauf  <und>  Übung' || exit 1
                printf '%s' "$input" | grep -q '2026-12-03T23:30:00Z' || exit 1
                [ "$3" = "Europe/Berlin" ] || exit 1
                printf '%%PDF-1.4'
                """, Duration.ofSeconds(3));
        var pdf = renderer.render(() -> DETAIL, BERLIN, "execution", "asc");
        assertEquals("training_2026-12-04_10km.pdf", pdf.filename());
        assertEquals("%PDF-1.4", new String(pdf.bytes(), java.nio.charset.StandardCharsets.US_ASCII));
    }

    @Test
    void rejectsAnotherRenderWithoutLoadingItsActivity() throws Exception {
        var renderer = renderer("printf '%%PDF-1.4'", Duration.ofSeconds(3));
        var entered = new CountDownLatch(1);
        var release = new CountDownLatch(1);
        try (var executor = Executors.newSingleThreadExecutor()) {
            var first = executor.submit(() -> renderer.render(() -> {
                entered.countDown();
                try {
                    if (!release.await(5, TimeUnit.SECONDS)) throw new AssertionError("Render slot test timed out");
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                    throw new AssertionError(e);
                }
                return DETAIL;
            }, BERLIN, "execution", "asc"));
            try {
                assertTrue(entered.await(5, TimeUnit.SECONDS));
                var busy = assertThrows(ResponseStatusException.class,
                        () -> renderer.render(() -> { throw new AssertionError("Activity was loaded"); }, BERLIN, "execution", "asc"));
                assertEquals(HttpStatus.SERVICE_UNAVAILABLE, busy.getStatusCode());
            } finally {
                release.countDown();
            }
            assertEquals("training_2026-12-04_10km.pdf", first.get(5, TimeUnit.SECONDS).filename());
        }
    }

    @Test
    void timesOutAndCanRetry() throws Exception {
        var renderer = renderer("sleep 60", Duration.ofMillis(200));
        var timeout = assertThrows(ResponseStatusException.class, () -> renderer.render(() -> DETAIL, BERLIN, "execution", "asc"));
        assertEquals(HttpStatus.GATEWAY_TIMEOUT, timeout.getStatusCode());
        Files.writeString(directory.resolve("node"), "#!/bin/sh\nprintf '%%PDF-1.4'");
        assertEquals("training_2026-12-04_10km.pdf", renderer.render(() -> DETAIL, BERLIN, "execution", "asc").filename());
    }

    @Test
    void rejectsFailedAndInvalidOutput() throws Exception {
        var renderer = renderer("printf 'Not a PDF'", Duration.ofSeconds(3));
        var invalid = assertThrows(ResponseStatusException.class, () -> renderer.render(() -> DETAIL, BERLIN, "execution", "asc"));
        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, invalid.getStatusCode());
        Files.writeString(directory.resolve("node"), "#!/bin/sh\nexit 1");
        var failed = assertThrows(ResponseStatusException.class, () -> renderer.render(() -> DETAIL, BERLIN, "execution", "asc"));
        assertEquals(HttpStatus.SERVICE_UNAVAILABLE, failed.getStatusCode());
    }

    private ActivityPdfRenderer renderer(String command, Duration timeout) throws Exception {
        Path node = Files.createFile(directory.resolve("node"),
                PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rwx------")));
        Files.writeString(node, "#!/bin/sh\n" + command);
        return new ActivityPdfRenderer(node.toString(), directory.resolve("render.mjs"), directory, "", timeout);
    }
}
