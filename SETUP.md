# Next Day Cleaning CRM — Faz 1 kurulum notları

Faz 1: Zoom Phone aramaları ve Launch27 teklif/rezervasyonları CRM'e akar; lead listesi ve temsilci KPI paneli çalışır. Henüz müşteriye mesaj gönderilmez.

## Sayfalar
- `/` — temsilci KPI'ları (bugün / 7 gün / 30 gün): dönüşüm, rezervasyon, gelir, ortalama iş, arama, konuşma dakikası, iptal oranı; kaynağa göre dönüşüm.
- `/leads` — lead listesi, duruma göre filtre.
- `/agents` — temsilci ekleme: Zoom extension id + Launch27'deki adı.
- Giriş: tek ofis kullanıcısı (ADMIN_USER / ADMIN_PASSWORD). Temsilci bazlı giriş sonraki fazda.

## Ortam değişkenleri
`.env.example` dosyasına bakın. Gerçek değerler `.env` içine (depoya girmez).

## 1. Barındırma ve veritabanı
1. PostgreSQL: Neon veya Supabase'te ücretsiz bir veritabanı açın, bağlantı adresini `DATABASE_URL` yapın.
2. Uygulama: Vercel veya Render'a GitHub deposunu bağlayın, ortam değişkenlerini girin.
3. Tablolar her yayında otomatik oluşturulur/güncellenir (`prisma migrate deploy`, build adımında).

## 2. Zoom Phone bağlantısı (admin hesabı ile)
1. https://marketplace.zoom.us → Develop → Build App → **General App** (veya Webhook only).
2. Features → **Event Subscriptions** → ekle:
   - Endpoint URL: `https://<sizin-adresiniz>/api/webhooks/zoom`
   - Olaylar: Phone → **Callee call history completed**, **Caller call history completed**
3. **Secret Token**'ı `ZOOM_WEBHOOK_SECRET` olarak girin, sonra "Validate" deyin (uygulama doğrulamayı otomatik cevaplar).
4. Temsilcileri `/agents` sayfasına Zoom'daki adlarıyla girin; extension id ilk aramada otomatik kaydedilir. (Not: ilk gerçek olayda alan adlarını doğrulayacağız; parser Zoom dokümanındaki alan adlarına göre yazıldı.)

## 3. Launch27 bağlantısı (Zapier)
Launch27'nin Zapier'da sadece tetikleyicileri var, eylemi yok; bilgi tek yönlü CRM'e akar.
Her tetikleyici için bir Zap: **Launch27 → Webhooks by Zapier (POST)**
- URL: `https://<sizin-adresiniz>/api/webhooks/launch27`
- Header: `x-webhook-secret: <LAUNCH27_WEBHOOK_SECRET>`
- Payload type: JSON, alanlar:

| Alan | Değer |
| --- | --- |
| event | `quote_created` / `booking_created` / `booking_cancelled` / `booking_completed` (Zap'e göre sabit) |
| id | Quote veya Booking ID |
| customer_name, customer_email, customer_phone | Müşteri bilgileri |
| amount | Fiyat / toplam |
| service | Hizmet adı |
| service_date | Hizmet tarihi |
| created_by | Rezervasyonu giren temsilcinin adı |
| source | Müşterinin nereden geldiği (varsa) |

Tetikleyiciler: Quote Created, New Booking, Booking Cancelled, Booking Completed.

## Geliştirme
```
npm install
cp .env.example .env   # değerleri doldurun
npm run db:migrate
npm run dev
npm test
```
