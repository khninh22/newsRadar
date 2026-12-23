# News Radar: thiết kế giai đoạn 1 và 2

Ngày: 2026-12-20. Trạng thái: chờ duyệt.

Nhãn **[Đề xuất]** là lựa chọn của người viết, chưa phải điều chủ dự án đã nói.

## 1. Mục đích

Chủ dự án đang theo dõi X bằng tay mỗi ngày để bắt ưu đãi và tin công nghệ. Radar thay việc đó: tự gom tin từ nhiều nguồn, kể cả nguồn nước ngoài ít người Việt biết, tóm tắt sang tiếng Việt và báo nhanh những tin đáng chú ý.

Người dùng theo thứ tự: chính chủ dự án, nhóm của họ, rồi có thể là công chúng.

**Thành công là [Đề xuất]:** không cần lướt X hằng ngày mà vẫn kịp các ưu đãi, lỗ hổng và tin AI quan trọng.

## 2. Phạm vi

**Mục tiêu**
- 4 mục: Lỗ hổng, AI, Công nghệ, Ưu đãi (credit cloud/AI, phần mềm giảm giá hoặc miễn phí, mã khuyến mãi, những gì có lợi cho dân công nghệ).
- Web chứa tất cả tin; Telegram chỉ báo tin đáng chú ý.
- Tiêu đề và tóm tắt 2-3 câu tiếng Việt.
- Chi phí vận hành 0 đồng.

**Ưu đãi nào được nhận**

| Loại (`deal_type`) | Telegram | Web |
|---|---|---|
| `tech`: credit cloud/AI, phần mềm, công cụ dev, khóa học, VPS, tên miền | Có | Có |
| `other`: mọi loại game (kể cả miễn phí), đồ vật lý [Đề xuất] | Không | Không |

Ưu đãi giới hạn ở nước khác vẫn được nhận và báo như bình thường, vì chủ dự án muốn tự thử áp dụng. Tin chỉ ghi thêm nhãn vùng, ví dụ "Chỉ ghi áp dụng tại: Mỹ". Giới hạn vùng không làm giảm `importance`.

**Ngoài phạm vi giai đoạn 1-2**
- X, tài khoản người dùng, nhóm Telegram, tên miền, trang quản lý nguồn trên web.
- Dịch hoặc lưu toàn văn bài viết.

**Coi là thất bại nếu [Đề xuất]**
- Telegram báo nhiều đến mức người dùng tắt thông báo.
- Tin khẩn đến muộn vì phải chờ AI.
- AI bịa mã CVE, số phiên bản hoặc mã giảm giá.
- Một nguồn hỏng làm dừng cả hệ thống, hoặc hỏng mà không ai biết.

## 3. Lộ trình

| Giai đoạn | Kết quả |
|---|---|
| 1. Lõi | Lấy tin, gộp trùng, AI, báo về chat Telegram riêng của chủ dự án. Chạy trên máy Windows của họ |
| 2. Web | Trang tổng hợp, tìm kiếm, lọc, trang chi tiết. Vẫn chạy trên máy cá nhân |
| 3. Nhóm | Đưa lên Oracle, nhóm Telegram chia chủ đề, quản lý nguồn trên web, khóa truy cập cho nhóm |
| 4. Public | Tên miền, kênh công khai, giới hạn truy cập, cân nhắc trả tiền cho X |

Tài liệu này thiết kế chi tiết giai đoạn 1 và 2. Giai đoạn 3 và 4 có thiết kế riêng sau.

## 4. Các cách đã cân nhắc

- **A. Một ứng dụng tự viết, SQLite.** Kiểm soát trọn việc gộp tin và chấm điểm, báo nhanh. Viết nhiều hơn.
- **B. Ghép công cụ có sẵn** (Miniflux, n8n). Có kết quả sớm nhất, nhưng khó gộp và chấm điểm, vẫn phải viết web, nhiều dịch vụ phải bảo trì.
- **C. GitHub Actions và trang tĩnh.** Không cần máy chủ, nhưng lịch có thể trễ, tìm kiếm hạn chế.

**Đã chọn:** A làm khung, dùng lại công cụ miễn phí có sẵn ở chỗ phù hợp.

**[Đề xuất]** Dùng lại ở mức thư viện, không chạy Miniflux hay n8n:

| Việc | Dùng lại |
|---|---|
| Đọc RSS/Atom | `rss-parser` |
| Bot Telegram | `grammY` |
| Lịch chạy | `croner` |
| Tìm kiếm | FTS5 có sẵn trong SQLite |
| Nguồn không có RSS | RSSHub tự host qua Docker, chỉ bật khi thật sự cần |

Phần tự viết: gộp trùng, lọc, chấm điểm, điều phối AI, giao diện.

## 5. Kiến trúc [Đề xuất]

TypeScript trên Node 24, một tiến trình duy nhất, dữ liệu trong một file SQLite (`better-sqlite3`). Web dùng Hono, render HTML từ máy chủ.

```
Lịch → Bộ lấy tin → Chuẩn hóa → Gộp trùng → Lọc luật → Hàng đợi AI → Chấm điểm → Telegram
                                     └──────────── SQLite ────────────┘ → Web
```

Mỗi khối là một module độc lập, test riêng được:

| Module | Nhiệm vụ |
|---|---|
| `sources` | Đọc và kiểm tra `sources.yaml` |
| `fetchers` | Một bộ cho mỗi loại: `rss`, `cisa_kev`, `github_advisories`, `hf_papers`, `openrouter_free`, `telegram_public` |
| `dedupe` | Gộp tin trùng thành một câu chuyện (story) |
| `rules` | Loại tin rác theo từ khóa chặn trong cấu hình, nhận ra tin khẩn không cần AI |
| `ai` | Gọi nhà cung cấp, kiểm tra kết quả, quản lý hạn mức |
| `score` | Tính điểm và quyết định báo |
| `notify` | Gửi Telegram |
| `web` | Giao diện (giai đoạn 2) |

Bí mật (token Telegram, khóa AI) nằm trong `.env`, không commit. Có sẵn `.env.example`.

## 6. Nguồn tin

Khai báo trong `sources.yaml`, thêm bớt nguồn không cần sửa code:

```yaml
- id: bleepingcomputer
  type: rss
  url: https://www.bleepingcomputer.com/feed/
  category: security
  interval_minutes: 10
  trust: 2        # 1 cộng đồng, 2 báo/blog uy tín, 3 nguồn chính thức
```

Danh sách ban đầu. Tất cả đã trả dữ liệu khi thử ngày 2026-12-20:

| Mục | Nguồn | Chu kỳ |
|---|---|---|
| Lỗ hổng | CISA KEV (JSON), BleepingComputer, The Hacker News, Krebs on Security, SANS ISC, SecurityWeek, GitHub Advisories mức critical (JSON), Aikido, Dark Reading, The Register (mục bảo mật) | 10 phút |
| AI | OpenAI, Google DeepMind, blog Hugging Face, HF Daily Papers (JSON), Simon Willison, The Decoder, The Verge (mục AI), MIT Technology Review (mục AI) | 15 phút |
| Công nghệ | Hacker News front page (RSS), TechCrunch, GitHub Changelog, InfoQ, blog Cloudflare, Ars Technica (mục công nghệ), kênh Telegram công khai `zaihuapd` (tiếng Trung) | 15 phút |
| Ưu đãi | OzBargain theo thẻ `ai`, `cloud`, `cloud-hosting`, `software` (RSS), V2EX Deals (RSS, tiếng Trung), OpenRouter model miễn phí (JSON), HotUKDeals thẻ `software` (RSS); Vercel, Cloudflare Changelog, AWS What's New, Google Developers, Slickdeals (RSS, lọc tiêu đề bằng `only`); 9to5Google mục Google One (RSS), kênh Telegram công khai `vps_xhq` (tiếng Trung) | 10 phút |

**Ghi chú từ lần thử**
- Reddit trả 429/404 cho RSS không đăng nhập. Để sau, qua API chính thức nếu cần.
- GitHub Advisories chỉ lấy loại đã duyệt (`reviewed`) mức critical, khoảng 2 tin/ngày. Không lấy loại `malware` vì mỗi ngày có hàng chục gói rác ít người dùng.
- CISA KEV thêm 75 mục trong 30 ngày gần nhất, tức khoảng 2-3 tin khẩn mỗi ngày, có cả thiết bị doanh nghiệp ít người dùng.
- SANS ISC: chặn bài có chữ "Stormcast" (podcast hằng ngày). Nguồn phải đông người dùng: tên miền trong khoảng 30.000 hạng đầu Tranco, hoặc kênh Telegram từ 50.000 người theo dõi. Aikido lẫn bài tiếp thị, để AI chấm thấp.
- Anthropic không có RSS ở địa chỉ đã thử; tin của họ đến qua The Decoder, The Verge và TechCrunch.
- Đã bỏ Ars Technica vì nhiều tin phim, chính trị, khoa học chung. Horizon3 và Phoronix chặn truy cập tự động (403).
- Nguồn ưu đãi được chọn bằng cách đọc tiêu đề thật. Ví dụ đã thấy: "100,000 Free Manus AI Credits", credit khuyến mãi cho Claude, gói Google AI Pro 3 tháng, OVHcloud giảm tới 50%.
- `openrouter_free` so danh sách model có đuôi `:free` với lần trước, model mới xuất hiện thành một tin. Lần đầu chỉ lưu danh sách.
- Đã loại vì chủ yếu là hàng tiêu dùng hoặc phần mềm lạ: Slickdeals, OzBargain Freebies, BitsDuJour. NodeSeek và V2EX Promotions bị loại vì chủ yếu là rao vặt và bán lại tài khoản.
- `telegram_public` đọc trang xem trước công khai `t.me/s/<kênh>`, không cần tài khoản hay RSSHub. Bài trong kênh không có tiêu đề riêng, lấy dòng đầu làm tiêu đề.
- V2EX Deals lẫn bài giới thiệu kiếm hoa hồng và mua bán tài khoản; AI gắn `other` để loại.
- Các blog chính thức ở mục AI và Công nghệ cũng có thể ra tin Ưu đãi, vì AI phân loại theo nội dung chứ không theo nguồn.
- AppSumo không có RSS ở địa chỉ đã thử. 
- OpenAI trả về 1.481 bài trong một feed, nên bắt buộc có luật tin cũ bên dưới.
- Có thể thêm bằng cấu hình: Bluesky và Mastodon (RSS), kênh Telegram công khai khác (`telegram_public`). Dùng để thay dần tài khoản X khi biết chúng đăng song song ở đâu.

**Độ tin cậy (`trust`) ban đầu**
- 3: CISA KEV, GitHub Advisories, OpenAI, Google DeepMind, blog Hugging Face, GitHub Changelog, OpenRouter, Vercel, Cloudflare Changelog, AWS, Google Developers.
- 1: V2EX Deals, HotUKDeals, `zaihuapd`, `vps_xhq`.
- 2: mọi nguồn còn lại. Hacker News front page và OzBargain ở mức 2 vì tin đã qua bình chọn.

**Luật lấy tin**
- Nếu trích đoạn ngắn hơn 100 ký tự (hay gặp ở Hacker News), tải trang gốc và chỉ lấy thẻ mô tả (`og:description` hoặc `meta description`). Giới hạn 10 giây và 1 MB, chặn địa chỉ mạng nội bộ. Không lấy được thì thôi.
- Lần đầu chạy một nguồn: lưu tin trong 48 giờ gần nhất, **không báo Telegram**.
- Bỏ qua tin cũ hơn 7 ngày. Tin không có ngày dùng thời điểm lấy được.
- CISA KEV dùng `dateAdded` làm ngày. Lấy từ kho GitHub chính thức `cisagov/kev-data`, vì cisa.gov bắt đầu trả 403 từ ngày 2026-12-21.
- Gửi `ETag`/`If-Modified-Since` khi máy chủ hỗ trợ. Thời gian chờ 20 giây, tối đa 5 nguồn cùng lúc.
- User-Agent chung chung, không chứa thông tin cá nhân.
- Lỗi thì giãn cách dần, tối đa 6 giờ. Nguồn lỗi liên tục 24 giờ thì gửi một tin cảnh báo về Telegram.

## 7. Gộp tin trùng

Hai bài thuộc cùng một câu chuyện nếu thỏa một điều kiện:
1. Cùng URL sau khi chuẩn hóa (bỏ tham số theo dõi, `www`, dấu `/` cuối).
2. Cùng mã CVE trong tiêu đề, trong vòng 7 ngày.
3. Tiêu đề giống nhau từ 0,4 trở lên (Jaccard trên từ đã bỏ từ phổ biến), có ít nhất 3 từ trùng, không chứa số phiên bản khác nhau, cùng mục, trong vòng 48 giờ. Ngưỡng ban đầu là 0,6; hạ xuống sau khi đo trên 391 tiêu đề thật, vì 0,6 bỏ sót gần hết các tin cùng sự kiện.

Riêng Ưu đãi chỉ dùng điều kiện 1 và 3 với ngưỡng 0,8, vì tiêu đề deal hay giống nhau dù khác sản phẩm.

Bài từ CISA KEV chỉ gộp theo đúng mã CVE của nó.

Câu chuyện lấy bài có `trust` cao nhất làm bài chính, bằng nhau thì lấy bài đến trước; không phụ thuộc thứ tự đến. "Nguồn khác" đếm theo số nguồn khác nhau: hai bài cùng một nguồn tính một, còn Hacker News dẫn link tới bài gốc vẫn tính là một nguồn vì cho thấy tin được quan tâm. Bài mới nhập vào không gọi lại AI.

## 8. Xử lý AI

**Đầu vào:** tiêu đề và tối đa 600 ký tự trích đoạn từ feed. Không tải toàn văn.

**Đầu ra** cho mỗi câu chuyện, dạng JSON được kiểm tra bằng schema:
- `title_vi`, `summary_vi` (2-3 câu, hoặc 1 câu nếu đầu vào chỉ có tiêu đề, không suy diễn thêm; giữ nguyên thuật ngữ và tên sản phẩm)
- `category`: một trong 4 mục, hoặc `irrelevant`. Giá trị này thay cho mục mặc định của nguồn. Tin `irrelevant` không báo và bị ẩn trên web
- `importance`: 1-5, kèm `reason_vi` một câu
- `deal_type` cho tin Ưu đãi, theo bảng ở mục 2
- `cves`, `deal_expires_at`, `deal_code`, `deal_value`, `deal_region`: để trống nếu nguồn không nêu

**Thang `importance`:**

| Mức | Lỗ hổng | AI và Công nghệ | Ưu đãi |
|---|---|---|---|
| 5 | Đang bị khai thác, hoặc nghiêm trọng ở phần mềm rất phổ biến | Model hoặc sản phẩm lớn ra mắt, sự kiện ảnh hưởng cả ngành | Miễn phí hoặc credit giá trị cao, ai cũng nhận được |
| 4 | Nghiêm trọng, phần mềm phổ biến | Công cụ, bản phát hành đáng thử ngay | Giảm sâu cho công cụ dân công nghệ hay dùng |
| 3 | Đáng biết, ảnh hưởng hẹp | Tin đáng đọc | Ưu đãi khá, ít người cần |
| 2 | Phân tích, tin cũ nhắc lại | Tin nhỏ | Giảm ít hoặc nhiều điều kiện |
| 1 | Không đáng chú ý | Không đáng chú ý | Không đáng chú ý |

**Gom lô:** tối đa 10 câu chuyện mỗi lượt. Gửi sớm khi câu chuyện chờ lâu nhất đã quá 5 phút (Lỗ hổng, Ưu đãi) hoặc 20 phút (AI, Công nghệ). Tin khẩn gửi ngay, không chờ đủ lô.

**Nhà cung cấp:** Groq chính, Gemini dự phòng, sau một giao diện chung. Model và hạn mức nằm trong cấu hình, vì số liệu công khai mâu thuẫn nhau. Khi cài đặt, xem hạn mức thật trong tài khoản rồi điền vào.

**Ước tính tải:** khoảng 300 câu chuyện/ngày. Vì có gửi sớm, số lượt có thể vượt 100 và token vượt 135.000. Nếu sát hạn mức, tăng thời gian chờ gom lô trước tiên. Đây là ước tính, giai đoạn 1 phải ghi lại số đo thật.

**Hạn mức:** tự đếm lượt và token mỗi ngày. Đếm riêng cho từng nhà cung cấp. Khi Groq lỗi hoặc đã dùng 80%, chuyển sang Gemini nếu có khóa. Khi mọi nhà cung cấp đều quá 80%, chỉ xử lý tin khẩn, Lỗ hổng và Ưu đãi; phần còn lại chờ sang ngày mới. Tin chờ quá 48 giờ giữ nguyên tiếng Anh.

**Chống bịa:** mã CVE, số phiên bản và mã giảm giá trong kết quả phải xuất hiện nguyên văn trong đầu vào. Trường có cấu trúc không khớp thì xóa. Nếu tóm tắt chứa chi tiết không khớp thì thử lại một lần, vẫn sai thì bỏ tóm tắt và hiện tiêu đề gốc.

**An toàn:** nội dung feed là dữ liệu không tin cậy. Prompt tách rõ dữ liệu với chỉ dẫn; AI không có công cụ nào để gọi; mọi nội dung được escape khi hiển thị; link chỉ nhận `http` và `https`.

## 9. Chấm điểm và thông báo

**Tin khẩn, báo ngay, không chờ AI:**
- CVE mới xuất hiện trong CISA KEV, kể cả khi câu chuyện về CVE đó đã có từ nguồn khác. Mỗi CVE báo khẩn đúng một lần.
- "Mới" là chưa có trong danh sách KEV đã lưu, không xét tuổi. Nhờ vậy máy tắt cả cuối tuần vẫn báo bù. Lần chạy đầu chỉ lưu danh sách, không báo. Nếu có hơn 5 CVE mới cùng lúc thì gộp vào một tin.

Nếu AI chưa xong, gửi bằng tiếng Anh, rồi sửa chính tin nhắn đó khi có bản tiếng Việt.

**Tin thường** báo khi điểm đạt ngưỡng của mục:

`điểm = importance × 2 + trust của bài chính + min(số nguồn khác, 3)`

Khi chưa có kết quả AI sau 30 phút, tạm dùng `importance = 3`. Nhờ vậy tin được nhiều nguồn cùng đưa vẫn có thể được báo lúc AI hỏng; tin đơn lẻ thì chờ.

| Mục | Ngưỡng ban đầu |
|---|---|
| Lỗ hổng | 11 |
| AI | 11 |
| Công nghệ | 12 |
| Ưu đãi | 9 |

Điểm tính lại khi có thêm nguồn, nên một tin có thể vượt ngưỡng sau. Mỗi câu chuyện chỉ báo thường một lần, và không báo thường nữa nếu đã báo khẩn. Chỉ báo thường tin có bài đầu tiên trong 24 giờ; ưu đãi đã hết hạn thì không báo.

**Thời điểm gửi:** có tin đạt ngưỡng là gửi ngay, bất kể giờ nào. Không có giờ yên lặng, không gom bản tóm tắt, không giới hạn số tin mỗi ngày. Muốn bớt tin thì nâng ngưỡng.

Ngưỡng của từng mục nằm trong file cấu hình.

**Mẫu tin nhắn:**

```
🔴 LỖ HỔNG · đang bị khai thác
Chrome vá lỗi zero-day CVE-2026-xxxx
Tóm tắt 2-3 câu tiếng Việt.
Nguồn: CISA KEV (+2 nguồn khác)
→ Đọc bài gốc   → Xem trên Radar
```

Link "Xem trên Radar" chỉ xuất hiện từ giai đoạn 3, vì trước đó link không mở được trên điện thoại.

**Phản hồi [Đề xuất]:** mỗi tin có hai nút 👍 và 👎. Phản hồi được lưu để chỉnh ngưỡng bằng tay. Giai đoạn này chưa tự học. Bot chỉ nhận lệnh từ chat ID của chủ dự án.

**Gửi lỗi:** thử lại tối đa 5 lần, tôn trọng `retry_after`. Trạng thái gửi nằm trong cơ sở dữ liệu nên khởi động lại không báo trùng.

## 10. Dữ liệu

| Bảng | Nội dung chính |
|---|---|
| `sources_state` | Lần lấy cuối, ETag, số lỗi liên tiếp |
| `articles` | Nguồn và URL chuẩn hóa (duy nhất theo cặp), tiêu đề gốc, trích đoạn, ngày đăng, `story_id` |
| `stories` | Mục, tiêu đề và tóm tắt tiếng Việt, importance, điểm, thông tin ưu đãi, trạng thái AI |
| `kev_seen` | Mã CVE đã thấy trong KEV |
| `notifications` | Khóa duy nhất: `story:<id>` cho tin thường, `cve:<mã>` cho tin khẩn; `story_id`, message ID, trạng thái, số lần thử |
| `feedback` | `story_id`, đánh giá, thời điểm |
| `ai_usage` | Ngày, nhà cung cấp, số lượt, số token |

Giữ tin 90 ngày rồi xóa. Thời gian lưu theo UTC, hiển thị theo giờ Việt Nam.

## 11. Web (giai đoạn 2)

Giao diện tiếng Việt, dùng tốt trên điện thoại, có chế độ sáng và tối.

```
│ News Radar  │ Tất cả  Lỗ hổng  AI  Ưu đãi  │ Nổi bật 24 giờ,  │
│ [Tìm tin]   │ [T3 15] [T4 16] … [T2 21]    │ ưu đãi sắp hết   │
│ Xem nhanh   │ 501 tin       Tóm tắt  Xếp   │ hạn; mở một tin  │
│ Nguồn tin   │ 21 Hôm nay                   │ thì tin đó hiện  │
│ Tình trạng  │ 19:05 Tiêu đề          [lưu] │ ở đây            │
```

- **Trang chính:** mới nhất trước, 30 tin mỗi trang. Tin chia theo ngày. Lọc theo mục, nguồn và từng ngày trên dải lịch. Ưu đãi hết hạn bị ẩn, có công tắc để hiện lại.
- **Trang chi tiết** `/s/:id`: tóm tắt, tiêu đề gốc, lý do được đánh giá quan trọng, mọi nguồn cùng đưa tin, tối đa 5 tin liên quan (cùng CVE hoặc tiêu đề gần giống), link bài gốc.
- **Tìm kiếm:** tiêu đề gốc, tiêu đề và tóm tắt tiếng Việt; gõ không dấu vẫn ra.
- **Trang tình trạng** `/status`: từng nguồn còn chạy không, hạn mức AI đã dùng.
- Web chỉ lắng nghe ở `localhost`. Trên máy chủ, một Worker của Cloudflare có địa chỉ cố định chuyển yêu cầu qua đường hầm tới web. Không có đăng nhập: ai có link cũng xem được. Mỗi trình duyệt giữ tin đã lưu và đã đọc riêng bằng một cookie ẩn danh, xóa sau 90 ngày không dùng.

- **Xem nhanh:** quan trọng (từ 4/5), đang bị khai thác, có mã giảm giá, sắp hết hạn (7 ngày), đã báo Telegram, đã lưu. Mục chưa có tin thì ẩn, trừ "Đã lưu". Sắp xếp theo mới nhất hoặc quan trọng nhất.
- **Lưu và đã đọc:** nằm trong bảng `marks`, riêng cho từng người. Tin đã lưu không bị xóa sau 90 ngày.
- **Màu nền và hiện tóm tắt** nhớ bằng cookie. Mọi thao tác ghi đều chặn yêu cầu từ trang khác.

Phong cách: chủ dự án giao cho skill ui-ux-pro-max, sau đó chọn [freebie-radar](https://github.com/ZiChuanLan/freebie-radar) làm mẫu tham khảo về độ gọn. Mỗi tin hai dòng, danh sách trải hết chiều ngang, chi tiết chỉ mở khi bấm vào tin. Không chép mã của họ. Phông Be Vietnam Pro.

## 12. Kiểm thử và nghiệm thu

- Test tự động cho chuẩn hóa URL, gộp trùng, chấm điểm, hạn mức, đối chiếu chống bịa.
- Bộ lấy tin test bằng phản hồi mẫu đã lưu; test không gọi mạng thật.
- AI và Telegram có bản giả để test cả luồng.

**Giai đoạn 1 xong khi:** chạy 3 ngày liên tục trong lúc máy bật; không báo trùng; khởi động lại không mất tin chờ; một nguồn hỏng không ảnh hưởng nguồn khác; tin khẩn đến Telegram trong 15 phút từ khi xuất hiện trong feed; có số đo thật về số tin và token mỗi ngày.

**Giai đoạn 2 xong khi:** lọc, tìm kiếm và trang chi tiết chạy đúng ở cỡ màn hình điện thoại và máy tính; trang chính mở dưới 1 giây với 20.000 tin.

## 13. Ràng buộc và rủi ro

- **Máy cá nhân tắt thì radar dừng.** Khi bật lại, hệ thống lấy bù tin còn trong feed. Giai đoạn 3 giải quyết hẳn.
- **Oracle:** theo InfoQ, hạn mức ARM miễn phí giảm còn 2 OCPU/12 GB từ 18/8/2026; máy quá nhàn rỗi có thể bị thu hồi. Phải kiểm tra lại trên trang chính thức ở giai đoạn 3. Dữ liệu cần sao lưu ra ngoài máy đó.
- **X:** không có đường miễn phí ổn định. Kiến trúc cho phép thêm một bộ lấy tin X sau.
- **Hạn mức AI miễn phí có thể đổi.** Hệ thống vẫn phải chạy được khi không có AI.

## 14. Chủ dự án cần chuẩn bị

- Bot Telegram tạo qua @BotFather.
- Khóa API Groq; khóa Gemini nếu muốn có dự phòng.

## 15. Để người xây quyết định

Cấu trúc thư mục, công cụ test, cách viết truy vấn, từ ngữ prompt, danh sách từ phổ biến khi so tiêu đề, cách chạy nền trên Windows.
