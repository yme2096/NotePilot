package app.notepilot;

import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Durable, per-Groq-account conservative demo quotas, shared by all JVM instances.
 * A Postgres transaction-scoped advisory lock makes checking and reserving atomic.
 * Provider 429 errors remain authoritative if the organization uses the API elsewhere.
 */
@Component
final class AiUsageLimiter {
    private final JdbcTemplate db;

    AiUsageLimiter(JdbcTemplate db) {
        this.db = db;
    }

    @Transactional
    public void reserveAudio(int seconds) {
        if (seconds < 1 || seconds > 305) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Audio chunk must not exceed five minutes");
        }
        reserve("audio", seconds);
    }

    @Transactional
    public void reserveNotes() {
        reserve("notes", 0);
    }

    private void reserve(String category, int seconds) {
        db.queryForObject("select pg_advisory_xact_lock(2026, 1225)", (rs, row) -> 1);
        db.update("delete from ai_usage where requested_at < now() - interval '25 hours'");
        Map<String, Object> counts = db.queryForMap("""
            select coalesce(sum(amount) filter (where requested_at > now() - interval '1 hour'), 0) as hour_amount,
                   coalesce(sum(amount), 0) as day_amount,
                   count(*) filter (where requested_at > now() - interval '1 minute') as minute_requests,
                   count(*) as day_requests
            from ai_usage
            where category = ? and requested_at > now() - interval '24 hours'
            """, category);
        long hour = ((Number) counts.get("hour_amount")).longValue();
        long day = ((Number) counts.get("day_amount")).longValue();
        long minuteRequests = ((Number) counts.get("minute_requests")).longValue();
        long dayRequests = ((Number) counts.get("day_requests")).longValue();
        // Below Groq Free published ceilings: 1,800 ASH, 7,200 ASD,
        // 10 RPM and 100 RPD; chat request limits also leave headroom.
        boolean exceeded = category.equals("audio")
            ? hour + seconds > 1500 || day + seconds > 6000 || minuteRequests >= 8 || dayRequests >= 80
            : minuteRequests >= 5 || dayRequests >= 60;
        if (exceeded) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                    "NotePilot free-tier safety quota reached. Saved work is preserved; retry after the quota resets.");
        }
        db.update("insert into ai_usage(category, amount) values (?,?)", category, seconds);
    }
}
