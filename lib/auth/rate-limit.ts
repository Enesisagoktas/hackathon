/**
 * Basit, bellek içi deneme sınırlayıcı (sabit pencere).
 *
 * Giriş ve kayıt uçlarını kaba kuvvet şifre denemelerine karşı korur. Sayaçlar
 * süreç belleğinde tutulur: tek sunuculu kurulum için yeterlidir; birden çok
 * örnek çalıştırılıyorsa (yatay ölçekleme, serverless) Redis gibi paylaşılan
 * bir depoya taşınmalıdır.
 */

type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();
const MAX_TRACKED_KEYS = 10_000;

export type RateLimitResult = { allowed: boolean; retryAfterSeconds: number };

export function checkRateLimit(key: string, limit: number, windowMs: number): RateLimitResult {
  const now = Date.now();
  let bucket = buckets.get(key);

  if (!bucket || bucket.resetAt <= now) {
    if (buckets.size >= MAX_TRACKED_KEYS) {
      pruneExpired(now);
    }
    bucket = { count: 0, resetAt: now + windowMs };
    buckets.set(key, bucket);
  }

  bucket.count += 1;

  return {
    allowed: bucket.count <= limit,
    retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))
  };
}

/** Başarılı girişten sonra o anahtarın sayacını sıfırlar. */
export function resetRateLimit(key: string): void {
  buckets.delete(key);
}

/** İstemci IP'si: proxy arkasında X-Forwarded-For'un ilk değeri. */
export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  const first = forwarded?.split(",")[0]?.trim();
  return first || request.headers.get("x-real-ip")?.trim() || "unknown";
}

function pruneExpired(now: number): void {
  buckets.forEach((bucket, key) => {
    if (bucket.resetAt <= now) {
      buckets.delete(key);
    }
  });

  // Hâlâ doluysa en eskileri at: saldırgan sınırsız anahtar üretip belleği şişiremesin.
  if (buckets.size >= MAX_TRACKED_KEYS) {
    const overflow = buckets.size - MAX_TRACKED_KEYS + 1;
    let removed = 0;
    for (const key of Array.from(buckets.keys())) {
      if (removed >= overflow) break;
      buckets.delete(key);
      removed += 1;
    }
  }
}
