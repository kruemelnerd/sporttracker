package local.runningdashboard;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.time.Duration;
import java.time.Instant;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.function.Supplier;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.scheduling.concurrent.ThreadPoolTaskExecutor;
import org.springframework.stereotype.Service;
import jakarta.annotation.PreDestroy;

@Service
class ActivityPdfCache {
    private static final Logger LOG = LoggerFactory.getLogger(ActivityPdfCache.class);
    private static final Duration TTL = Duration.ofDays(42);
    private static final int FORMAT_VERSION = 1;
    private final Object[] locks = new Object[256];
    private final Path directory;
    private final ThreadPoolTaskExecutor executor;

    ActivityPdfCache(@Value("${running-dashboard.pdf.cache-directory}") Path directory) {
        this.directory = directory.toAbsolutePath().normalize();
        java.util.Arrays.setAll(locks, ignored -> new Object());
        executor = new ThreadPoolTaskExecutor();
        executor.setCorePoolSize(1);
        executor.setMaxPoolSize(1);
        executor.setQueueCapacity(100);
        executor.setThreadNamePrefix("activity-pdf-cache-");
        executor.setRejectedExecutionHandler(new ThreadPoolExecutor.AbortPolicy());
        executor.initialize();
    }

    ActivityPdfRenderer.Pdf get(long id, Supplier<ActivityPdfRenderer.Pdf> render) {
        synchronized (lock(id)) {
            long started = System.nanoTime();
            var cached = read(id);
            if (cached != null) {
                LOG.info("Activity PDF cache hit in {} ms", (System.nanoTime() - started) / 1_000_000);
                return cached;
            }
            var pdf = render.get();
            write(id, pdf);
            return pdf;
        }
    }

    ActivityPdfRenderer.Pdf renderUncached(long id, Supplier<ActivityPdfRenderer.Pdf> render) {
        synchronized (lock(id)) { return render.get(); }
    }

    @PreDestroy
    void shutdown() { executor.shutdown(); }

    void prewarm(long id, Supplier<ActivityPdfRenderer.Pdf> render) {
        try {
            executor.execute(() -> {
                try { get(id, render); }
                catch (RuntimeException exception) { LOG.info("PDF cache warm-up failed for activity {}", id); }
            });
        } catch (RuntimeException exception) {
            LOG.debug("PDF cache warm-up queue is full");
        }
    }

    void invalidate(long id) {
        synchronized (lock(id)) {
            try {
                Files.deleteIfExists(pdfPath(id));
                Files.deleteIfExists(metadataPath(id));
            } catch (IOException exception) {
                LOG.warn("Could not invalidate cached PDF for activity {}", id);
            }
        }
    }

    @Scheduled(cron = "0 17 3 * * *")
    void removeExpired() {
        try {
            if (!Files.isDirectory(directory)) return;
            try (var files = Files.newDirectoryStream(directory, "*.meta")) {
                for (Path metadata : files) {
                    try {
                        String[] values = Files.readString(metadata).split("\n", 3);
                        long id = Long.parseLong(metadata.getFileName().toString().replace(".meta", ""));
                        int version = Integer.parseInt(values[0]);
                        Instant created = Instant.ofEpochMilli(Long.parseLong(values[1]));
                        if (version != FORMAT_VERSION || !Instant.now().isBefore(created.plus(TTL))) invalidate(id);
                    } catch (RuntimeException | IOException ignored) {
                        Files.deleteIfExists(metadata);
                    }
                }
            }
        } catch (IOException exception) {
            LOG.warn("Could not clean expired PDF cache entries");
        }
    }

    private ActivityPdfRenderer.Pdf read(long id) {
        Path metadata = metadataPath(id);
        Path pdf = pdfPath(id);
        try {
            if (!Files.isRegularFile(metadata) || !Files.isRegularFile(pdf)) return null;
            String[] values = Files.readString(metadata).split("\n", 3);
            if (Integer.parseInt(values[0]) != FORMAT_VERSION) return null;
            Instant created = Instant.ofEpochMilli(Long.parseLong(values[1]));
            if (!Instant.now().isBefore(created.plus(TTL))) {
                invalidate(id);
                return null;
            }
            return new ActivityPdfRenderer.Pdf(values[2], Files.readAllBytes(pdf));
        } catch (IOException | RuntimeException exception) {
            invalidate(id);
            return null;
        }
    }

    private void write(long id, ActivityPdfRenderer.Pdf pdf) {
        try {
            Files.createDirectories(directory);
            Path pdfTemp = Files.createTempFile(directory, id + "-", ".tmp");
            Path metadataTemp = Files.createTempFile(directory, id + "-", ".tmp");
            try {
                Files.write(pdfTemp, pdf.bytes());
                Files.writeString(metadataTemp, FORMAT_VERSION + "\n" + Instant.now().toEpochMilli() + "\n" + pdf.filename(), StandardCharsets.UTF_8);
                Files.move(pdfTemp, pdfPath(id), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
                Files.move(metadataTemp, metadataPath(id), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            } finally {
                Files.deleteIfExists(pdfTemp);
                Files.deleteIfExists(metadataTemp);
            }
        } catch (IOException exception) {
            LOG.warn("Could not store PDF cache entry for activity {}", id);
        }
    }

    private Object lock(long id) { return locks[(Long.hashCode(id) & Integer.MAX_VALUE) % locks.length]; }
    private Path pdfPath(long id) { return directory.resolve(id + ".pdf"); }
    private Path metadataPath(long id) { return directory.resolve(id + ".meta"); }
}
