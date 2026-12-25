package app.notepilot;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseCookie;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1")
class Workspace {
    private static final String COOKIE = "notepilot_session";
    private final JdbcTemplate db;
    private final CloudAI cloud;
    private final ObjectMapper json;
    private final BCryptPasswordEncoder passwords = new BCryptPasswordEncoder(11);
    private final boolean secure;
    private final String origin;
    private final boolean googleEnabled;
    private long window;
    private int attempts;

    Workspace(JdbcTemplate db, ObjectMapper json, CloudAI cloud, @Value("${notepilot.secure-cookie}") boolean secure,
              @Value("${notepilot.origin}") String origin,
              @Value("${notepilot.google.enabled:false}") boolean googleEnabled) {
        this.cloud = cloud;
        this.db = db;
        this.json = json;
        this.secure = secure;
        this.origin = origin;
        this.googleEnabled = googleEnabled;
    }

    record Credentials(String email, String password) {}
    record Account(UUID id, String passwordHash) {}

    @GetMapping("/health")
    Map<String, String> health() {
        db.queryForObject("select 1", Integer.class);
        return Map.of("status", "UP");
    }

    @PostMapping("/register")
    @ResponseStatus(HttpStatus.CREATED)
    void register(@RequestBody Credentials request, HttpServletRequest http, HttpServletResponse response) {
        checkOrigin(http);
        limitAuthentication();
        String email = validate(request);
        UUID id = UUID.randomUUID();
        try {
            db.update("insert into account(id,email,password_hash) values (?,?,?)", id, email, passwords.encode(request.password()));
        } catch (DuplicateKeyException e) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Email already registered");
        }
        startSession(id, response);
    }

    @PostMapping("/login")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void login(@RequestBody Credentials request, HttpServletRequest http, HttpServletResponse response) {
        checkOrigin(http);
        limitAuthentication();
        String email = validate(request);
        List<Account> found = db.query("select id,password_hash from account where email=?",
                (rs, row) -> new Account(rs.getObject(1, UUID.class), rs.getString(2)), email);
        if (found.isEmpty() || found.getFirst().passwordHash() == null || !passwords.matches(request.password(), found.getFirst().passwordHash())) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Invalid credentials");
        }
        startSession(found.getFirst().id(), response);
    }

    @GetMapping("/auth/providers")
    Map<String, Boolean> providers() {
        return Map.of("google", googleEnabled);
    }

    @GetMapping("/account")
    Map<String, String> account(@CookieValue(name=COOKIE, required=false) String token) {
        UUID id = owner(token);
        return Map.of(
                "email", db.queryForObject("select email from account where id=?", String.class, id),
                "googleLinked", Boolean.toString(Boolean.TRUE.equals(db.queryForObject(
                        "select google_sub is not null from account where id=?", Boolean.class, id))));
    }

    @PostMapping("/auth/google/link")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void prepareGoogleLink(@CookieValue(name=COOKIE, required=false) String token,
            HttpServletRequest request) {
        checkOrigin(request);
        if (!googleEnabled) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        UUID id = owner(token);
        request.getSession(true).setAttribute("notepilot_google_link_account", id.toString());
    }

    void googleLogin(String sub, String email, HttpServletRequest request, HttpServletResponse response) {
        if (!googleEnabled || sub == null || sub.isBlank() || sub.length() > 255
                || email == null || email.length() > 254
                || !email.toLowerCase(Locale.ROOT).matches("[^@\\s]+@[^@\\s]+\\.[^@\\s]+"))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Unverified Google identity");
        String normalized = email.toLowerCase(Locale.ROOT);
        HttpSession session = request.getSession(false);
        Object linked = session == null ? null : session.getAttribute("notepilot_google_link_account");
        UUID id;
        if (linked != null) {
            session.removeAttribute("notepilot_google_link_account");
            try { id = UUID.fromString(linked.toString()); }
            catch (IllegalArgumentException bad) { throw new ResponseStatusException(HttpStatus.FORBIDDEN); }
            String existing = db.queryForObject("select email from account where id=?", String.class, id);
            if (!normalized.equals(existing))
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Google and account emails must match");
            try {
                if (db.update("update account set google_sub=? where id=? and (google_sub is null or google_sub=?)",
                        sub, id, sub) != 1)
                    throw new ResponseStatusException(HttpStatus.CONFLICT, "Google identity already differs");
            } catch (DuplicateKeyException conflict) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "Google identity already linked");
            }
        } else {
            List<UUID> existing = db.query("select id from account where google_sub=?",
                    (rs, row) -> rs.getObject(1, UUID.class), sub);
            if (!existing.isEmpty()) id = existing.getFirst();
            else {
                id = UUID.randomUUID();
                try {
                    db.update("insert into account(id,email,password_hash,google_sub) values(?,?,null,?)",
                            id, normalized, sub);
                } catch (DuplicateKeyException conflict) {
                    throw new ResponseStatusException(HttpStatus.CONFLICT,
                            "Existing email/password account: sign in and connect Google from the account page");
                }
            }
        }
        startSession(id, response);
    }

    @PostMapping("/logout")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void logout(@CookieValue(name=COOKIE, required=false) String token, HttpServletRequest http, HttpServletResponse response) {
        checkOrigin(http);
        if (token != null) db.update("delete from account_session where token_hash=?", digest(token));
        cookie(response, "", Duration.ZERO);
    }

    @DeleteMapping("/account")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void deleteAccount(@CookieValue(name=COOKIE, required=false) String token, HttpServletRequest http, HttpServletResponse response) {
        checkOrigin(http);
        db.update("delete from account where id=?", owner(token));
        cookie(response, "", Duration.ZERO);
    }

    @GetMapping(value="/recordings", produces="application/json")
    String recordings(@CookieValue(name=COOKIE, required=false) String token) {
        return db.queryForObject("""
                select coalesce(jsonb_agg(document order by updated_at desc),'[]'::jsonb)::text
                from recording where account_id=?
                """, String.class, owner(token));
    }

    @PutMapping("/recordings/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void save(@PathVariable UUID id, @CookieValue(name=COOKIE, required=false) String token,
              HttpServletRequest request) throws IOException {
        checkOrigin(request);
        UUID account = owner(token);
        byte[] body = request.getInputStream().readNBytes(524_289);
        if (body.length > 524_288) throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE);
        JsonNode document;
        try { document = json.readTree(body); }
        catch (IOException e) { throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid recording JSON"); }
        if (document == null || !id.toString().equals(document.path("id").asText()) ||
                !document.path("title").isTextual() || document.path("title").asText().length() > 160 ||
                !document.path("segments").isArray() || !document.path("outputs").isObject()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid recording");
        }
        int rows = db.update("""
                insert into recording(account_id,id,document)
                select ?,?,?::jsonb where (
                    select count(*) from recording where account_id=?
                ) < 50 or exists (select 1 from recording where account_id=? and id=?)
                on conflict(account_id,id) do update set document=excluded.document, updated_at=now()
                """, account, id, new String(body, StandardCharsets.UTF_8), account, account, id);
        if (rows == 0) throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "Account storage limit reached");
    }

    @DeleteMapping("/recordings/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void delete(@PathVariable UUID id, @CookieValue(name=COOKIE, required=false) String token, HttpServletRequest http) {
        checkOrigin(http);
        db.update("delete from recording where account_id=? and id=?", owner(token), id);
    }

    @PostMapping(value="/ai/transcribe", produces="application/json")
    String cloudTranscribe(@CookieValue(name=COOKIE, required=false) String token,
            @RequestHeader(value="X-AI-Consent", defaultValue="false") boolean consent,
            @RequestParam("file") org.springframework.web.multipart.MultipartFile file,
            HttpServletRequest http) throws IOException {
        checkOrigin(http);
        owner(token);
        if (!consent) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "External AI consent required");
        return cloud.transcribe(file);
    }

    @PostMapping(value="/ai/transcribe-m4a", produces="application/json")
    String cloudTranscribeM4a(@CookieValue(name=COOKIE, required=false) String token,
            @RequestHeader(value="X-AI-Consent", defaultValue="false") boolean consent,
            @RequestParam("file") org.springframework.web.multipart.MultipartFile file,
            HttpServletRequest http) throws IOException {
        checkOrigin(http);
        owner(token);
        if (!consent) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "External AI consent required");
        return cloud.transcribeM4a(file);
    }

    @PostMapping(value="/ai/notes", produces="application/json")
    String cloudNotes(@CookieValue(name=COOKIE, required=false) String token,
            @RequestHeader(value="X-AI-Consent", defaultValue="false") boolean consent,
            HttpServletRequest http) throws IOException {
        checkOrigin(http);
        owner(token);
        if (!consent) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "External AI consent required");
        byte[] body = http.getInputStream().readNBytes(32769);
        if (body.length > 32768) throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE);
        JsonNode payload;
        try { payload = json.readTree(body); }
        catch (IOException e) { throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid notes request"); }
        return cloud.notes(payload);
    }


    private void checkOrigin(HttpServletRequest request) {
        if (!origin.equals(request.getHeader("Origin"))) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
    }

    private synchronized void limitAuthentication() {
        long minute = System.currentTimeMillis() / 60_000;
        if (minute != window) { window = minute; attempts = 0; }
        if (++attempts > 25) throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "Try again in a minute");
    }

    private String validate(Credentials body) {
        if (body.email() == null || body.email().length() > 254 ||
                !body.email().strip().matches("[^@\\s]+@[^@\\s]+\\.[^@\\s]+") ||
                body.password() == null || body.password().length() < 10 ||
                body.password().getBytes(StandardCharsets.UTF_8).length > 72) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter an email and a password of 10–72 UTF-8 bytes");
        }
        return body.email().strip().toLowerCase(Locale.ROOT);
    }

    private UUID owner(String token) {
        if (token != null && token.length() == 72) {
            List<UUID> ids = db.query("select account_id from account_session where token_hash=? and expires_at>now()",
                    (rs, row) -> rs.getObject(1, UUID.class), digest(token));
            if (!ids.isEmpty()) return ids.getFirst();
        }
        throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
    }

    private void startSession(UUID id, HttpServletResponse response) {
        String token = UUID.randomUUID().toString() + UUID.randomUUID();
        db.update("delete from account_session where expires_at<=now()");
        db.update("insert into account_session values (?,?,now()+interval '7 days')", digest(token), id);
        cookie(response, token, Duration.ofDays(7));
    }

    private void cookie(HttpServletResponse response, String token, Duration age) {
        response.addHeader("Set-Cookie", ResponseCookie.from(COOKIE, token)
                .httpOnly(true).secure(secure).sameSite("Strict").path("/api/v1").maxAge(age).build().toString());
    }

    private static String digest(String token) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}