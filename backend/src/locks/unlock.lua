-- Safe distributed lock release (Redis Lua).
--
-- Why Lua: GET + conditional DEL must be atomic. Another client must not DELETE
-- our key between GET and DEL (classic mistaken "check then delete" race).
--
-- KEYS[1]  = full Redis key (e.g. locks:v1:order:...)
-- ARGV[1]  = ownership token set at acquire time (UUID string)
--
-- Returns: Redis integer — 1 if the key was deleted, 0 if we did not own the lock
--          (wrong token, key missing, or value mismatch).

if redis.call("GET", KEYS[1]) == ARGV[1] then
  return redis.call("DEL", KEYS[1])
else
  return 0
end
