package com.bulletrani.store;

import com.bulletrani.config.AppProperties;
import com.bulletrani.store.Models.*;
import jakarta.annotation.PostConstruct;
import org.springframework.data.domain.Sort;
import org.springframework.data.mongodb.core.FindAndModifyOptions;
import org.springframework.data.mongodb.core.MongoTemplate;
import org.springframework.data.mongodb.core.query.Criteria;
import org.springframework.data.mongodb.core.query.Query;
import org.springframework.data.mongodb.core.query.Update;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Component;

import java.time.Instant;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.stream.Collectors;

/**
 * MongoDB-backed game store. Replaces the legacy backend/data/store.json file.
 */
@Component
public class DataStore {
  private static final ZoneId IST_ZONE = ZoneId.of("Asia/Kolkata");
  private static final DateTimeFormatter YMD_FMT = DateTimeFormatter.ofPattern("yyyyMMdd");
  private final MongoTemplate mongo;
  private final BCryptPasswordEncoder bcrypt = new BCryptPasswordEncoder(10);
  private final String databaseName;

  public DataStore(MongoTemplate mongo, AppProperties props) {
    this.mongo = mongo;
    this.databaseName = props.getMongodb().getDatabase() == null || props.getMongodb().getDatabase().isBlank()
        ? "bullet_rani"
        : props.getMongodb().getDatabase();
  }

  @PostConstruct
  public void init() {
    String uri = System.getProperty("MONGODB_URI", System.getenv("MONGODB_URI"));
    if (uri == null || uri.isBlank()) {
      throw new IllegalStateException(
          "MONGODB_URI is required. Set it in backend-java/.env — JSON store.json is no longer used.");
    }
    seedDefaults();
    System.out.println("📦 MongoDB store ready — database `" + databaseName + "` (store.json disabled)");
  }

  private void seedDefaults() {
    putSettingIfAbsent("house_edge", "3.0");
    putSettingIfAbsent("min_bet", "10.0");
    putSettingIfAbsent("max_bet", "10000.0");
    putSettingIfAbsent("max_payout", "1000000.0");
    putSettingIfAbsent("max_crash_multiplier", "20.0");
    putSettingIfAbsent("max_round_stake", "0");
    putSettingIfAbsent("countdown_seconds", "5.0");
    putSettingIfAbsent("currency_symbol", "₹");

    ensureCounter("users", 0);
    ensureCounter("game_rounds", 0);
    ensureCounter("bets", 0);
    ensureCounter("transactions", 0);

    String adminPassword = firstEnv("ADMIN_PASSWORD");
    if (adminPassword == null || adminPassword.isBlank()) {
      throw new IllegalStateException("ADMIN_PASSWORD is required in backend-java/.env");
    }
    // Always sync admin password from env so rotations take effect on restart
    ensureSeedAdmin("admin", "admin@bulletrani.local", adminPassword);

    if (mongo.count(Query.query(Criteria.where("role").is("player")), User.class) == 0) {
      createUserInternal("TopGunPilot", "pilot@aviator.local", "pilot123", 0, "player");
      createUserInternal("LuckySky77", "sky77@aviator.local", "pilot123", 0, "player");
    }
  }

  private static String firstEnv(String key) {
    String v = System.getProperty(key);
    if (v == null || v.isBlank()) v = System.getenv(key);
    return v;
  }

  private void putSettingIfAbsent(String key, String value) {
    if (mongo.findById(key, Setting.class) == null) {
      Setting s = new Setting();
      s.key = key;
      s.value = value;
      mongo.save(s);
    }
  }

  private void ensureCounter(String key, long start) {
    if (mongo.findById(key, Counter.class) == null) {
      Counter c = new Counter();
      c.id = key;
      c.seq = start;
      mongo.save(c);
    }
  }

  private void ensureSeedAdmin(String username, String email, String password) {
    User existing = mongo.findOne(
        Query.query(new Criteria().orOperator(
            Criteria.where("username").regex("^" + username + "$", "i"),
            Criteria.where("email").regex("^" + email + "$", "i")
        )),
        User.class);

    if (existing == null) {
      existing = mongo.findOne(
          Query.query(new Criteria().andOperator(
              Criteria.where("role").is("admin"),
              new Criteria().orOperator(
                  Criteria.where("username").regex("^SuperAdmin$", "i"),
                  Criteria.where("email").is("admin@aviator.local")
              )
          )),
          User.class);
    }

    if (existing == null) {
      createUserInternal(username, email, password, 0, "admin");
      return;
    }

    existing.username = username;
    existing.email = email.toLowerCase(Locale.ROOT);
    existing.role = "admin";
    existing.isBanned = 0;
    existing.passwordHash = bcrypt.encode(password);
    mongo.save(existing);
  }

  public BCryptPasswordEncoder bcrypt() { return bcrypt; }

  public synchronized User findByLogin(String login) {
    String q = login.trim();
    return mongo.findOne(
        Query.query(new Criteria().orOperator(
            Criteria.where("username").regex("^" + java.util.regex.Pattern.quote(q) + "$", "i"),
            Criteria.where("email").regex("^" + java.util.regex.Pattern.quote(q.toLowerCase(Locale.ROOT)) + "$", "i")
        )),
        User.class);
  }

  public synchronized User findById(long id) {
    return mongo.findById(id, User.class);
  }

  public synchronized boolean existsUsernameOrEmail(String username, String email) {
    return mongo.exists(
        Query.query(new Criteria().orOperator(
            Criteria.where("username").regex("^" + java.util.regex.Pattern.quote(username) + "$", "i"),
            Criteria.where("email").regex("^" + java.util.regex.Pattern.quote(email) + "$", "i")
        )),
        User.class);
  }

  public synchronized User createUser(String username, String email, String password, double balance, String role) {
    return createUserInternal(username, email, password, balance, role);
  }

  /** Finds or creates a MongoDB player record for an operator-launched user. */
  public synchronized User findOrCreateProviderUser(String partnerCode, String externalUserId, String username) {
    String cleanPartner = (partnerCode != null && !partnerCode.isBlank()) ? partnerCode.trim().toUpperCase(Locale.ROOT) : "OP";
    String cleanExt = (externalUserId != null && !externalUserId.isBlank()) ? externalUserId.trim() : (username != null ? username.trim() : "guest");
    String syntheticEmail = ("op_" + cleanPartner + "_" + cleanExt + "@provider.local").toLowerCase(Locale.ROOT);
    User existing = mongo.findOne(Query.query(Criteria.where("email").is(syntheticEmail)), User.class);
    String display = (username != null && !username.isBlank()) ? username.trim() : cleanExt;
    if (existing != null) {
      if (!display.equals(existing.username)) {
        existing.username = display;
        mongo.save(existing);
      }
      return existing;
    }
    return createUserInternal(display, syntheticEmail, UUID.randomUUID().toString(), 0, "player");
  }

  private User createUserInternal(String username, String email, String password, double balance, String role) {
    User u = new User();
    u.id = next("users");
    u.username = username.trim();
    u.email = email.trim().toLowerCase(Locale.ROOT);
    u.passwordHash = bcrypt.encode(password);
    u.balance = balance;
    u.role = role;
    u.isBanned = 0;
    u.createdAt = Instant.now().toString();
    return mongo.save(u);
  }

  public synchronized void updateBalance(long userId, double balance) {
    mongo.updateFirst(
        Query.query(Criteria.where("_id").is(userId)),
        Update.update("balance", round2(balance)),
        User.class);
  }

  public synchronized void setBanned(long userId, int banned) {
    mongo.updateFirst(
        Query.query(Criteria.where("_id").is(userId)),
        Update.update("is_banned", banned),
        User.class);
  }

  public synchronized void setRole(long userId, String role) {
    mongo.updateFirst(
        Query.query(Criteria.where("_id").is(userId)),
        Update.update("role", role),
        User.class);
  }

  public synchronized void setPassword(long userId, String raw) {
    mongo.updateFirst(
        Query.query(Criteria.where("_id").is(userId)),
        Update.update("password_hash", bcrypt.encode(raw)),
        User.class);
  }

  public synchronized List<User> listUsers() {
    List<User> users = mongo.find(new Query().with(Sort.by(Sort.Direction.DESC, "_id")), User.class);
    return users;
  }

  public synchronized long countPlayers() {
    return mongo.count(Query.query(Criteria.where("role").is("player")), User.class);
  }

  public synchronized String getSetting(String key, String fallback) {
    Setting s = mongo.findById(key, Setting.class);
    return s != null && s.value != null ? s.value : fallback;
  }

  public synchronized double getSettingDouble(String key, double fallback) {
    try { return Double.parseDouble(getSetting(key, String.valueOf(fallback))); }
    catch (Exception e) { return fallback; }
  }

  public synchronized Map<String, String> allSettings() {
    Map<String, String> map = new LinkedHashMap<>();
    for (Setting s : mongo.findAll(Setting.class)) {
      map.put(s.key, s.value);
    }
    return map;
  }

  public synchronized void putSettings(Map<String, ?> updates) {
    updates.forEach((k, v) -> {
      Setting s = new Setting();
      s.key = k;
      s.value = String.valueOf(v);
      mongo.save(s);
    });
  }

  public synchronized long maxRoundNumber() {
    GameRound r = mongo.findOne(
        new Query().with(Sort.by(Sort.Direction.DESC, "round_number")).limit(1),
        GameRound.class);
    return r != null ? r.roundNumber : 1000;
  }

  public synchronized GameRound insertRound(long roundNumber, String serverSeed, String clientSeed,
                                            String hash, String seedHash, long nonce, String chainHash,
                                            double crashMultiplier) {
    GameRound r = new GameRound();
    String nowIso = Instant.now().toString();
    String ymd = formatYmd(nowIso);
    r.id = next("game_rounds");
    r.roundNumber = roundNumber;
    r.roundCode = formatCode("RND", ymd, roundNumber);
    r.serverSeed = serverSeed;
    r.clientSeed = clientSeed;
    r.hash = hash;
    r.seedHash = seedHash;
    r.nonce = nonce;
    r.chainHash = chainHash;
    r.crashMultiplier = crashMultiplier;
    r.status = "waiting";
    r.startedAt = nowIso;
    return mongo.save(r);
  }

  public synchronized void setRoundInProgress(long id) {
    mongo.updateFirst(
        Query.query(Criteria.where("_id").is(id)),
        Update.update("status", "in_progress"),
        GameRound.class);
  }

  public synchronized void completeRound(long id, double crashMultiplier) {
    mongo.updateFirst(
        Query.query(Criteria.where("_id").is(id)),
        new Update()
            .set("status", "completed")
            .set("crash_multiplier", crashMultiplier)
            .set("crashed_at", Instant.now().toString()),
        GameRound.class);
  }

  public synchronized void updateRoundCrashMultiplier(long id, double crashMultiplier) {
    mongo.updateFirst(
        Query.query(Criteria.where("_id").is(id)),
        Update.update("crash_multiplier", round2(crashMultiplier)),
        GameRound.class);
  }

  public synchronized List<GameRound> recentCompleted(int limit) {
    return mongo.find(
        Query.query(Criteria.where("status").is("completed"))
            .with(Sort.by(Sort.Direction.DESC, "round_number"))
            .limit(limit),
        GameRound.class);
  }

  public synchronized String lastChainHash() {
    GameRound r = mongo.findOne(
        Query.query(Criteria.where("status").is("completed").and("chain_hash").ne(null))
            .with(Sort.by(Sort.Direction.DESC, "_id"))
            .limit(1),
        GameRound.class);
    return r != null && r.chainHash != null ? r.chainHash : "GENESIS";
  }

  public synchronized Bet insertBet(long roundId, long userId, int panelId, double amount, Double autoCashout) {
    return insertBet(roundId, null, userId, panelId, amount, autoCashout, "local", null);
  }

  public synchronized Bet insertBet(long roundId, long userId, int panelId, double amount, Double autoCashout,
                                    String walletSource, String providerCode) {
    return insertBet(roundId, null, userId, panelId, amount, autoCashout, walletSource, providerCode);
  }

  public synchronized Bet insertBet(long roundId, String roundCode, long userId, int panelId, double amount,
                                    Double autoCashout, String walletSource, String providerCode) {
    Bet b = new Bet();
    String nowIso = Instant.now().toString();
    String ymd = formatYmd(nowIso);
    b.id = next("bets");
    b.betCode = formatCode("BET", ymd, b.id);
    b.roundId = roundId;
    if (roundCode != null && !roundCode.isBlank()) {
      b.roundCode = roundCode;
    } else {
      GameRound gr = mongo.findById(roundId, GameRound.class);
      b.roundCode = gr != null ? resolveRoundCode(gr) : formatCode("RND", ymd, roundId);
    }
    b.userId = userId;
    b.panelId = panelId;
    b.betAmount = amount;
    b.autoCashout = autoCashout;
    b.cashoutMultiplier = null;
    b.winAmount = 0;
    b.status = "active";
    b.walletSource = walletSource == null || walletSource.isBlank() ? "local" : walletSource.trim();
    b.providerCode = providerCode;
    b.createdAt = nowIso;
    return mongo.save(b);
  }

  /** Per wallet_source volume / payout / GGR for real players (user_id > 0). */
  public synchronized Map<String, Map<String, Double>> sumFinanceByWalletSource() {
    List<Bet> bets = mongo.find(
        Query.query(Criteria.where("user_id").gt(0).and("status").ne("cancelled")),
        Bet.class);
    Map<String, Map<String, Double>> out = new LinkedHashMap<>();
    for (Bet b : bets) {
      String src = (b.walletSource == null || b.walletSource.isBlank()) ? "local" : b.walletSource;
      Map<String, Double> row = out.computeIfAbsent(src, k -> {
        Map<String, Double> m = new LinkedHashMap<>();
        m.put("volume", 0.0);
        m.put("payout", 0.0);
        m.put("bets", 0.0);
        m.put("wins", 0.0);
        return m;
      });
      row.put("volume", row.get("volume") + b.betAmount);
      row.put("bets", row.get("bets") + 1);
      if ("cashed_out".equals(b.status)) {
        row.put("payout", row.get("payout") + b.winAmount);
        row.put("wins", row.get("wins") + 1);
      }
    }
    for (Map<String, Double> row : out.values()) {
      row.put("volume", round2(row.get("volume")));
      row.put("payout", round2(row.get("payout")));
      row.put("ggr", round2(row.get("volume") - row.get("payout")));
      double vol = row.get("volume");
      row.put("rtp", vol > 0 ? round2((row.get("payout") / vol) * 100) : 0.0);
    }
    return out;
  }

  public synchronized void cashoutBetDb(long betId, double mult, double win) {
    mongo.updateFirst(
        Query.query(Criteria.where("_id").is(betId)),
        new Update()
            .set("status", "cashed_out")
            .set("cashout_multiplier", mult)
            .set("win_amount", win),
        Bet.class);
  }

  public synchronized void markBet(long betId, String status) {
    mongo.updateFirst(
        Query.query(Criteria.where("_id").is(betId)),
        Update.update("status", status),
        Bet.class);
  }

  public synchronized double sumVolumeReal() {
    List<Bet> bets = mongo.find(
        Query.query(Criteria.where("user_id").gt(0).and("status").ne("cancelled")),
        Bet.class);
    return round2(bets.stream().mapToDouble(b -> b.betAmount).sum());
  }

  public synchronized double sumPayoutsReal() {
    List<Bet> bets = mongo.find(
        Query.query(Criteria.where("user_id").gt(0).and("status").is("cashed_out")),
        Bet.class);
    return round2(bets.stream().mapToDouble(b -> b.winAmount).sum());
  }

  public synchronized long countCompletedRounds() {
    return mongo.count(Query.query(Criteria.where("status").is("completed")), GameRound.class);
  }

  public synchronized Tx insertTx(long userId, String type, double amount, double balanceAfter, String description) {
    Tx t = new Tx();
    t.id = next("transactions");
    t.userId = userId;
    t.type = type;
    t.amount = amount;
    t.balanceAfter = balanceAfter;
    t.description = description;
    t.createdAt = Instant.now().toString();
    return mongo.save(t);
  }

  public synchronized List<Map<String, Object>> listTransactions(int limit) {
    List<Tx> txs = mongo.find(
        new Query().with(Sort.by(Sort.Direction.DESC, "_id")).limit(limit),
        Tx.class);
    return txs.stream().map(t -> {
      User u = findById(t.userId);
      Map<String, Object> m = new LinkedHashMap<>();
      m.put("id", t.id);
      m.put("user_id", t.userId);
      m.put("username", u != null ? u.username : "Unknown");
      m.put("type", t.type);
      m.put("amount", t.amount);
      m.put("balance_after", t.balanceAfter);
      m.put("description", t.description);
      m.put("created_at", t.createdAt);
      return m;
    }).collect(Collectors.toList());
  }

  public synchronized List<Tx> userTransactions(long userId) {
    return mongo.find(
        Query.query(Criteria.where("user_id").is(userId))
            .with(Sort.by(Sort.Direction.DESC, "_id"))
            .limit(50),
        Tx.class);
  }

  public synchronized List<Map<String, Object>> topWins() {
    List<Bet> bets = mongo.find(
        Query.query(Criteria.where("status").is("cashed_out"))
            .with(Sort.by(Sort.Direction.DESC, "win_amount"))
            .limit(15),
        Bet.class);
    return bets.stream().map(b -> {
      User u = findById(b.userId);
      Map<String, Object> m = new LinkedHashMap<>();
      m.put("id", b.id);
      m.put("bet_amount", b.betAmount);
      m.put("cashout_multiplier", b.cashoutMultiplier);
      m.put("win_amount", b.winAmount);
      m.put("created_at", b.createdAt);
      m.put("username", u != null ? u.username : "Unknown");
      return m;
    }).collect(Collectors.toList());
  }

  public synchronized List<Map<String, Object>> userBets(long userId) {
    return userBets(userId, 50);
  }

  public synchronized List<Map<String, Object>> userBets(long userId, int limit) {
    int safeLimit = Math.max(1, Math.min(limit, 100));
    List<Bet> list = mongo.find(
        Query.query(Criteria.where("user_id").is(userId))
            .with(Sort.by(Sort.Direction.DESC, "_id"))
            .limit(safeLimit),
        Bet.class);
    return enrichBets(list);
  }

  /** Admin Player-wise Bet History (per-player summary + detailed bets). */
  public synchronized Map<String, Object> adminPlayerHistory(Long userIdFilter, int limit) {
    int safeLimit = Math.max(1, Math.min(limit, 200));
    List<User> allUsers = listUsers();
    Map<Long, User> userById = new HashMap<>();
    for (User u : allUsers) userById.put(u.id, u);

    List<Bet> allRealBets = mongo.find(
        Query.query(Criteria.where("user_id").gt(0))
            .with(Sort.by(Sort.Direction.DESC, "_id")),
        Bet.class);

    Map<Long, Map<String, Object>> statsByUser = new LinkedHashMap<>();
    for (User u : allUsers) {
      if (!"player".equals(u.role)) continue;
      Map<String, Object> s = new LinkedHashMap<>();
      s.put("userId", u.id);
      s.put("username", u.username);
      s.put("email", u.email);
      s.put("balance", u.balance);
      s.put("totalBets", 0L);
      s.put("wins", 0L);
      s.put("losses", 0L);
      s.put("cancelled", 0L);
      s.put("totalWagered", 0.0);
      s.put("totalPayout", 0.0);
      s.put("netProfitLoss", 0.0);
      s.put("lastBetAt", null);
      statsByUser.put(u.id, s);
    }

    for (Bet b : allRealBets) {
      User u = userById.get(b.userId);
      Map<String, Object> s = statsByUser.computeIfAbsent(b.userId, id -> {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("userId", id);
        m.put("username", u != null ? u.username : "Player #" + id);
        m.put("email", u != null ? u.email : "");
        m.put("balance", u != null ? u.balance : 0.0);
        m.put("totalBets", 0L);
        m.put("wins", 0L);
        m.put("losses", 0L);
        m.put("cancelled", 0L);
        m.put("totalWagered", 0.0);
        m.put("totalPayout", 0.0);
        m.put("netProfitLoss", 0.0);
        m.put("lastBetAt", null);
        return m;
      });
      if (s.get("lastBetAt") == null) s.put("lastBetAt", b.createdAt);
      s.put("totalBets", ((Number) s.get("totalBets")).longValue() + 1);
      if ("cancelled".equals(b.status)) {
        s.put("cancelled", ((Number) s.get("cancelled")).longValue() + 1);
      } else {
        double wager = ((Number) s.get("totalWagered")).doubleValue() + b.betAmount;
        double payout = ((Number) s.get("totalPayout")).doubleValue() + ("cashed_out".equals(b.status) ? b.winAmount : 0.0);
        s.put("totalWagered", round2(wager));
        s.put("totalPayout", round2(payout));
        s.put("netProfitLoss", round2(payout - wager));
        if ("cashed_out".equals(b.status)) {
          s.put("wins", ((Number) s.get("wins")).longValue() + 1);
        } else if ("lost".equals(b.status)) {
          s.put("losses", ((Number) s.get("losses")).longValue() + 1);
        }
      }
    }

    List<Bet> filtered = allRealBets.stream()
        .filter(b -> userIdFilter == null || userIdFilter <= 0 || b.userId == userIdFilter)
        .limit(safeLimit)
        .collect(Collectors.toList());

    List<Map<String, Object>> playerSummaries = new ArrayList<>(statsByUser.values());
    playerSummaries.sort((a, b) -> Long.compare(
        ((Number) b.get("totalBets")).longValue(),
        ((Number) a.get("totalBets")).longValue()));

    Map<String, Object> out = new LinkedHashMap<>();
    out.put("players", playerSummaries);
    out.put("bets", enrichBets(filtered, userById));
    return out;
  }

  /** Admin Round-wise History (each round with RND code and its player bets). */
  public synchronized List<Map<String, Object>> adminRoundHistory(int limit) {
    int safeLimit = Math.max(1, Math.min(limit, 200));
    List<GameRound> rounds = mongo.find(
        new Query().with(Sort.by(Sort.Direction.DESC, "round_number")).limit(safeLimit),
        GameRound.class);
    if (rounds.isEmpty()) return List.of();

    Set<Long> roundIds = rounds.stream().map(r -> r.id).collect(Collectors.toSet());
    List<Bet> bets = mongo.find(
        Query.query(Criteria.where("round_id").in(roundIds).and("user_id").gt(0))
            .with(Sort.by(Sort.Direction.DESC, "_id")),
        Bet.class);

    Map<Long, GameRound> roundById = new HashMap<>();
    for (GameRound r : rounds) roundById.put(r.id, r);
    Map<Long, User> userById = new HashMap<>();
    for (User u : listUsers()) userById.put(u.id, u);

    Map<Long, List<Map<String, Object>>> betsByRound = new HashMap<>();
    for (Bet b : bets) {
      GameRound r = roundById.get(b.roundId);
      betsByRound.computeIfAbsent(b.roundId, k -> new ArrayList<>())
          .add(betHistoryMap(b, r, userById.get(b.userId)));
    }

    List<Map<String, Object>> out = new ArrayList<>(rounds.size());
    for (GameRound r : rounds) {
      List<Map<String, Object>> rBets = betsByRound.getOrDefault(r.id, List.of());
      double totalWagered = 0;
      double totalPayout = 0;
      long wins = 0;
      long losses = 0;
      for (Map<String, Object> bm : rBets) {
        String st = String.valueOf(bm.get("status"));
        if ("cancelled".equals(st)) continue;
        double amt = ((Number) bm.getOrDefault("betAmount", 0)).doubleValue();
        double win = "cashed_out".equals(st) ? ((Number) bm.getOrDefault("winAmount", 0)).doubleValue() : 0.0;
        totalWagered += amt;
        totalPayout += win;
        if ("cashed_out".equals(st)) wins++;
        else if ("lost".equals(st)) losses++;
      }

      String roundCode = resolveRoundCode(r);
      Map<String, Object> m = new LinkedHashMap<>();
      m.put("id", r.id);
      m.put("roundId", r.id);
      m.put("roundNumber", r.roundNumber);
      m.put("round_number", r.roundNumber);
      m.put("roundCode", roundCode);
      m.put("round_code", roundCode);
      m.put("crashMultiplier", r.crashMultiplier);
      m.put("crash_multiplier", r.crashMultiplier);
      m.put("status", r.status);
      m.put("startedAt", r.startedAt);
      m.put("crashedAt", r.crashedAt);
      m.put("serverSeed", r.serverSeed);
      m.put("clientSeed", r.clientSeed);
      m.put("seedHash", r.seedHash);
      m.put("nonce", r.nonce);
      m.put("chainHash", r.chainHash);
      m.put("totalBets", rBets.size());
      m.put("winsCount", wins);
      m.put("lossesCount", losses);
      m.put("totalWagered", round2(totalWagered));
      m.put("totalPayout", round2(totalPayout));
      m.put("houseProfitLoss", round2(totalWagered - totalPayout));
      m.put("bets", rBets);
      out.add(m);
    }
    return out;
  }

  private List<Map<String, Object>> enrichBets(List<Bet> list) {
    return enrichBets(list, null);
  }

  private List<Map<String, Object>> enrichBets(List<Bet> list, Map<Long, User> preloadedUsers) {
    if (list.isEmpty()) return List.of();
    Set<Long> rids = list.stream().map(b -> b.roundId).collect(Collectors.toSet());
    Map<Long, GameRound> roundById = new HashMap<>();
    for (GameRound r : mongo.find(Query.query(Criteria.where("_id").in(rids)), GameRound.class)) {
      roundById.put(r.id, r);
    }
    Map<Long, User> userById = preloadedUsers != null ? preloadedUsers : new HashMap<>();
    if (preloadedUsers == null) {
      Set<Long> uids = list.stream().map(b -> b.userId).collect(Collectors.toSet());
      for (User u : mongo.find(Query.query(Criteria.where("_id").in(uids)), User.class)) {
        userById.put(u.id, u);
      }
    }
    return list.stream()
        .map(b -> betHistoryMap(b, roundById.get(b.roundId), userById.get(b.userId)))
        .collect(Collectors.toList());
  }

  private static Map<String, Object> betHistoryMap(Bet b, GameRound r, User u) {
    long roundNumber = r != null ? r.roundNumber : b.roundId;
    String betCode = resolveBetCode(b);
    String roundCode = r != null ? resolveRoundCode(r)
        : (b.roundCode != null && !b.roundCode.isBlank()
            ? b.roundCode
            : formatCode("RND", formatYmd(b.createdAt), roundNumber));
    Double profitLoss = computeProfitLoss(b);
    Map<String, Object> m = new LinkedHashMap<>();
    m.put("id", b.id);
    m.put("betId", b.id);
    m.put("bet_id", b.id);
    m.put("betCode", betCode);
    m.put("bet_code", betCode);
    m.put("round_id", b.roundId);
    m.put("roundId", roundNumber);
    m.put("roundNumber", roundNumber);
    m.put("round_number", roundNumber);
    m.put("roundCode", roundCode);
    m.put("round_code", roundCode);
    m.put("userId", b.userId);
    m.put("user_id", b.userId);
    m.put("username", u != null ? u.username : "Player #" + b.userId);
    m.put("panelId", b.panelId);
    m.put("bet_amount", b.betAmount);
    m.put("betAmount", b.betAmount);
    m.put("cashout_multiplier", b.cashoutMultiplier);
    m.put("cashoutMultiplier", b.cashoutMultiplier);
    m.put("win_amount", b.winAmount);
    m.put("winAmount", b.winAmount);
    m.put("profit_loss", profitLoss);
    m.put("profitLoss", profitLoss);
    m.put("status", b.status);
    m.put("walletSource", b.walletSource);
    m.put("created_at", b.createdAt);
    m.put("createdAt", b.createdAt);
    m.put("round_crash_multiplier", r != null ? r.crashMultiplier : 1.0);
    m.put("roundCrashMultiplier", r != null ? r.crashMultiplier : 1.0);
    return m;
  }

  public static Double computeProfitLoss(Bet b) {
    if ("cashed_out".equals(b.status)) return round2(b.winAmount - b.betAmount);
    if ("cancelled".equals(b.status)) return 0.0;
    if ("active".equals(b.status)) return null;
    return round2(-b.betAmount);
  }

  public static String resolveRoundCode(GameRound r) {
    if (r == null) return null;
    if (r.roundCode != null && !r.roundCode.isBlank()) return r.roundCode;
    return formatCode("RND", formatYmd(r.startedAt), r.roundNumber);
  }

  public static String resolveBetCode(Bet b) {
    if (b == null) return null;
    if (b.betCode != null && !b.betCode.isBlank()) return b.betCode;
    return formatCode("BET", formatYmd(b.createdAt), b.id);
  }

  public static String formatYmd(String isoTimestamp) {
    try {
      Instant inst = (isoTimestamp != null && !isoTimestamp.isBlank()) ? Instant.parse(isoTimestamp) : Instant.now();
      return ZonedDateTime.ofInstant(inst, IST_ZONE).format(YMD_FMT);
    } catch (Exception e) {
      return ZonedDateTime.now(IST_ZONE).format(YMD_FMT);
    }
  }

  public static String formatCode(String prefix, String ymd, long count) {
    return String.format(Locale.ROOT, "%s-%s-%04d", prefix, ymd, Math.max(1L, count));
  }

  private long next(String key) {
    Counter updated = mongo.findAndModify(
        Query.query(Criteria.where("_id").is(key)),
        new Update().inc("seq", 1),
        FindAndModifyOptions.options().returnNew(true).upsert(true),
        Counter.class);
    if (updated == null || updated.seq <= 0) {
      throw new IllegalStateException("Failed to allocate id for counter: " + key);
    }
    return updated.seq;
  }

  public static double round2(double v) {
    return Math.round(v * 100.0) / 100.0;
  }
}
