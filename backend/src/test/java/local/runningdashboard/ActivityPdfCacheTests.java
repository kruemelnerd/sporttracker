package local.runningdashboard;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertSame;

import java.nio.file.Files;
import java.time.Instant;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class ActivityPdfCacheTests {
    @TempDir
    java.nio.file.Path directory;

    @Test
    void storesHitUntilInvalidatedAndRecreatesExpiredEntries() throws Exception {
        var cache = new ActivityPdfCache(directory);
        try {
            var renders = new AtomicInteger();
            var original = new ActivityPdfRenderer.Pdf("training.pdf", "%PDF-1.4".getBytes());
            var render = (java.util.function.Supplier<ActivityPdfRenderer.Pdf>) () -> {
                renders.incrementAndGet();
                return original;
            };

            assertSame(original, cache.get(23, render));
            assertEquals(original.filename(), cache.get(23, render).filename());
            assertEquals(1, renders.get());

            Files.writeString(directory.resolve("23.meta"), "1\n" + Instant.EPOCH.toEpochMilli() + "\ntraining.pdf");
            cache.removeExpired();
            assertFalse(Files.exists(directory.resolve("23.pdf")));
            assertSame(original, cache.get(23, render));
            assertEquals(2, renders.get());

            cache.invalidate(23);
            assertSame(original, cache.get(23, render));
            assertEquals(3, renders.get());
        } finally {
            cache.shutdown();
        }
    }

    @Test
    void renderFailureDoesNotCreateCacheEntry() {
        var cache = new ActivityPdfCache(directory);
        try {
            org.junit.jupiter.api.Assertions.assertThrows(IllegalStateException.class,
                    () -> cache.get(42, () -> { throw new IllegalStateException("render failed"); }));
            assertEquals(0, directory.toFile().list().length);
        } finally {
            cache.shutdown();
        }
    }

    @Test
    void replacesEntriesFromAnOlderExportLayoutVersion() throws Exception {
        var cache = new ActivityPdfCache(directory);
        try {
            var oldBytes = "%PDF-old".getBytes();
            Files.write(directory.resolve("7.pdf"), oldBytes);
            Files.writeString(directory.resolve("7.meta"), "1\n" + Instant.now().toEpochMilli() + "\nold.pdf");
            var renders = new AtomicInteger();

            var result = cache.get(7, () -> {
                renders.incrementAndGet();
                return new ActivityPdfRenderer.Pdf("new.pdf", "%PDF-new".getBytes());
            });

            assertEquals(1, renders.get());
            assertEquals("new.pdf", result.filename());
            assertEquals("2", Files.readString(directory.resolve("7.meta")).split("\n", 2)[0]);
        } finally {
            cache.shutdown();
        }
    }
}
