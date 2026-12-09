# Audit UX/UI các trang người dùng ToyFlow

Ngày: 2026-12-09 · Phạm vi: `frontend/src` (chỉ trang user) · Chỉ đánh giá, không sửa code.

> **Về ảnh chụp:** chưa chụp màn hình 375px/1440px. Backend chưa chạy, và `server/.env` hiện trỏ tới DB dùng chung. Khởi động backend sẽ bật các job định kỳ (timer đơn, hết hạn quyên góp...) và chúng ghi vào DB đó. Mọi nhận xét dưới đây đều dẫn chứng bằng `file:dòng`. Kích thước 375px được suy ra từ class Tailwind/CSS. Cần chụp ảnh thì chạy bằng MongoDB local có replica set (xem câu hỏi mở số 1).

---

## 1. Tóm tắt: 5 nguyên nhân gốc

1. **Phần lớn trang tài khoản rời khỏi khung site và dùng khung dashboard có sidebar dọc.** 21 trang dùng `AccountLayout` (đơn thuê, đơn mua, ví, tin đăng, quyên góp, hồ sơ, yêu thích, checkout...). Khung này **thay hẳn** header của site bằng sidebar cố định rộng 288px (`components/ui/app-sidebar.tsx:134-160`, `styles/components.css:51` `fixed inset-y-0 left-0 w-72`). Bố cục này cùng kiểu với `AdminLayout.tsx:38-81` (`Layout.Sider` 240px + `Menu`). Khi vào "Đơn thuê", người dùng mất ô tìm kiếm, menu Thuê/Mua/Quyên góp, chuông thông báo, tin nhắn và nút "Đăng đồ chơi" (các thứ này đều nằm trong `layouts/site/site-header.tsx:60-105`). Kết quả là cảm giác "vào trang quản trị". Logo cũng mang nhãn **"Cổng phụ huynh"** (`app-sidebar.tsx:84`), một cách gọi mang giọng cổng nội bộ.

2. **Trên mobile (<1024px), các trang tài khoản không có điều hướng.** Sidebar bị ẩn (`styles/components.css:51` `hidden lg:flex`). Thanh trên chỉ còn logo, nút đổi theme và nút Đăng xuất (`layouts/account/account-layout.tsx:17-23`, `account-layout.css:13`). Không có menu, không có nút quay lại, không có chuông và tin nhắn. Phụ huynh dùng điện thoại đang ở "Ví" muốn sang "Đơn thuê" thì phải bấm logo về trang chủ rồi mở menu avatar. Đây là lỗi nặng nhất về mặt sử dụng.

3. **Trang danh sách là "hàng dữ liệu", không phải thẻ sản phẩm.** Mỗi hàng mở đầu bằng **mã đơn/mã tin**, rồi đến trạng thái, sau đó mới là tên đồ chơi:
   - `pages/rental-requests-page.tsx:153-157`: `rental-row__code` đứng trước `rental-row__title`
   - `pages/purchase-orders-page.tsx:114`: `{order.code} · {formatDateTime(...)}`
   - `features/toy-listings/components/my-listing-row.tsx:81`: "Mã {displayCode} · Đăng ngày..."
   - `pages/my-donations-page.tsx:41`, `pages/my-donation-requests-page.tsx:38`: `request.code` in đậm màu primary

   Ảnh thumbnail nhỏ (52–64px, `features/rentals/rentals.css:196,2237`). Desktop chia 5 cột cố định `64px 1fr 240px 140px 20px` (`rentals.css:2279`), tức là một bảng trá hình.

4. **Dùng lại component back-office của admin và đặt thẻ số liệu (KPI) lên đầu trang user.**
   - `components/common/StatusTabs.tsx:1` (antd `Tabs` + `Badge` đếm số kiểu hàng đợi, `showZero`) được dùng chung ở `my-donations-page.tsx:106`, `my-donation-requests-page.tsx:97` **và** 7 trang admin (ToyModerationQueue, AdminWithdrawals, DisputeList...).
   - `StatusTag`, `DonationTimeline` dùng chung với `AdminDonationRequestDetailPage`.
   - Thẻ KPI: `features/toy-listings/components/listing-stats.tsx:4-10` (5 thẻ "Tổng tin đăng / Chờ kiểm duyệt..." với số đệm "08", dòng 13), và `pages/donation-history-page.tsx:95-109` (3 thẻ `Stat`).

5. **Không có bản sắc thương hiệu "gia đình". Hiện có 3 hệ màu chồng nhau, hệ phía user mang chất "corporate/luxury".**
   - Màu user: navy `#14284b` + vàng đồng `#a8854f` (`index.css:48,51,67,73`), tiêu đề dùng serif **Playfair Display** (`index.css:31`). Đây là phong cách ngân hàng/khách sạn, không ấm áp, không vui tươi.
   - antd phía user dùng `colorPrimary: '#24338a'` (`contexts/theme-provider.tsx:24`). Admin dùng teal `#2f7d6d` (`styles/palette.ts:6`). Badge của `StatusTabs` lại lấy `palette.textMuted` của admin (`StatusTabs.tsx:37`).
   - CSS bị phân mảnh thành ít nhất 3 bộ tiền tố (`site-*`, `tf-*`, `rental-*`) cộng với Tailwind inline. Riêng `rentals.css` có 2.546 dòng. Mỗi trang tự định nghĩa nút, breadcrumb, empty state riêng: `rental-crumbs`, `tf-breadcrumb` và breadcrumb Tailwind inline ở `wallet-page.tsx:69`.

---

## 2. Bảng đánh giá từng trang

Điểm "giống admin": 1 = rất thân thiện, 5 = rất giống back-office.

| Trang | Layout | Giống admin | Vấn đề bố cục chính (dẫn chứng) | Mức độ |
|---|---|---|---|---|
| Trang chủ `/` | Site | 1 | Bố cục mua sắm tốt (hero, danh mục, thẻ đồ chơi: `pages/home-page.tsx:28-35`). Tông navy/vàng + serif hơi "sang trọng" so với đối tượng phụ huynh | Thấp |
| Tìm đồ chơi `/toys` | Site | 2 | Dùng khung site nhưng thẻ lại dùng hệ `tf-*` của khu tài khoản (`account-layout.css:30` ghi rõ `.catalog-page` mượn thẻ tf-*) | Thấp |
| Chi tiết `/toys/:id` | Site | 2 | `rental-booking-card.tsx` dài 487 dòng; CSS trang chi tiết 1.319 dòng. Nên kiểm tra mật độ trên 375px | TB |
| Tổ chức từ thiện `/organizations` | Site | 2 | Ổn. `OrganizationDetails` dùng antd `Descriptions` (dùng chung với admin `OrganizationsPage`) | Thấp |
| Mua `/toys/:id/buy` | **Account** | 4 | Checkout nằm trong khung sidebar tài khoản, mục "Đơn mua bán" sáng (`purchase-checkout-page.tsx`). Mất ngữ cảnh "đang mua hàng", không có thanh bước (giỏ → địa chỉ → thanh toán) | **Cao** |
| Đơn mua/bán `/purchases` | Account | 4 | Hàng có mã đơn + giờ tạo (`purchase-orders-page.tsx:114`); gợi ý việc cần làm chỉ là chữ `text-xs` màu cam "→ ..." (`:116`); thumbnail 64px | **Cao** |
| Chi tiết đơn mua | Account | 3 | Có `PurchaseProgress` (stepper 3 bước): điểm tốt. Vẫn dùng antd `Card` x4 | TB |
| Đơn thuê `/rentals/mine` | Account | 4 | Đoạn dẫn dài 2 câu về quy trình (`rental-requests-page.tsx:58`); có 2 tầng tab (vai + nhóm trạng thái, `:253-268`); hàng mở đầu bằng mã (`:154`); desktop chia 5 cột kiểu bảng | **Cao** |
| Yêu cầu thuê `/rentals/requests` | Account | 4 | Như trên. Lead "Duyệt yêu cầu dựa trên điểm tin cậy..." (`:49`) mang giọng kiểm duyệt | **Cao** |
| Chi tiết đơn thuê | Account | 4 | Đầu trang: mã + badge + đồng hồ (`rental-request-detail-page.tsx:354-361`). **Không có stepper tiến độ**: lịch sử trạng thái chỉ là timeline đặt **cuối trang** (`:464-469`); khối tiền dạng `dl` kế toán (`:422-453`) | **Cao** |
| Tin đăng `/listings` | Account | **5** | 5 thẻ KPI trên đầu (`listing-stats.tsx`); tiêu đề phụ "Quản lý toàn bộ..." (`my-listings-page.tsx:65`); mỗi hàng có tới 5 nút thao tác (`my-listing-row.tsx:121-186`) cao khoảng 32px (`my-listings.css:273` `py-1.5 text-[13px]`) | **Cao** |
| Đăng tin `/listings/new` | Account | 3 | Dòng "Chế độ: Tạo tin mới" (`toy-listing-editor-page.tsx:97`) mang giọng kỹ thuật; form dài một trang, không chia bước | TB |
| Quyên góp `/donations` | Account | **5** | Dùng `StatusTabs` của admin (antd Tabs + Badge đếm, `my-donations-page.tsx:106`); mã phiếu in đậm (`:41`); antd `Pagination` | **Cao** |
| Tạo quyên góp `/donations/new` | Account | 3 | Bố cục 2 cột form + aside (`new-donation-page.tsx:281`); không có bước; màn thành công đơn giản | TB |
| Yêu cầu nhận đồ `/donation-requests/mine` | Account | **5** | Giống `/donations`: `StatusTabs`, `StatusTag`, mã yêu cầu (`:38,97`) | **Cao** |
| Lịch sử quyên góp `/profile/donations` | Account | 4 | 3 thẻ KPI (`donation-history-page.tsx:95-109`); nút "Quản lý phiếu" (`:90`) | TB |
| Hồ sơ `/profile` | Account | 3 | Có `ProfileHero` thân thiện, nhưng tiêu đề bị đóng trong thẻ `tf-card editor-header` riêng (`profile-page.tsx:49-51`); trạng thái tải chỉ là chữ "Đang tải hồ sơ..." (`:67`) | TB |
| Xác minh `/profile/verification` | Account | 3 | Dùng class `listings-header__title` mượn của trang tin đăng (`identity-verification-page.tsx:168`). Không có trong sidebar, chỉ có trong menu avatar | TB |
| Ví `/wallet` | Account | 3 | Tốt: 2 thẻ số dư lớn (`wallet-balance-cards.tsx`), empty state rõ. Lịch sử giao dịch dạng danh sách + bộ lọc + phân trang antd là chấp nhận được với ví | Thấp |
| Yêu thích `/favorites` | Account | 3 | Lưới thẻ có ảnh (`favorites-page.tsx:13`) đúng kiểu mua sắm, **nhưng** đặt trong khung sidebar tài khoản thay vì khung site | TB |
| Thông báo `/notifications` | Site | 2 | Ổn; dùng khung site (`notifications-page.tsx:16`) nên **không nhất quán** với 21 trang tài khoản | Thấp |
| Chat `/chat` | Site | 1 | Ổn (2 cột danh sách/phòng); dùng font serif cho tiêu đề (`chat.css:57`) | Thấp |
| Đăng nhập / Đăng ký | Auth | 1 | Có panel thương hiệu; đăng ký có `Steps`. Thân thiện | Thấp |

**Về điều hướng (C):** từ trang chủ:
- Tìm: 1–2 bước (ô hero).
- Thuê: tìm → chi tiết → chọn ngày → gửi yêu cầu, tức 3–4 bước. Sau đó phải **chờ chủ đồ duyệt** rồi mới quay lại thanh toán. Bước "quay lại" này phụ thuộc vào thông báo, nhưng thông báo không có trên trang tài khoản (nguyên nhân 1).
- Mua: chi tiết → Mua ngay → checkout, 3 bước.
- Đăng bán: nút "Đăng đồ chơi" trên header, 1 bước tới form.
- Quyên góp: menu "Quyên góp" trỏ tới `/#do-choi-quyen-gop` (`routes/paths.ts:51`), tức một mục neo trên trang chủ, không phải form. Muốn tạo phiếu thì đi qua CTA trong section (`features/home/home-content.ts:133`), ít nhất 2 bước.
- Ví, chat, thông báo: có trên header site (`site-header.tsx:90-91`) nhưng **biến mất** khi vào khu tài khoản.

**Kiến trúc thông tin không nhất quán:** menu avatar có 12 liên kết (`layouts/site/account-menu.tsx:44-77`). Sidebar có 10 mục khác danh sách đó (`app-sidebar.tsx:45-76`):
- sidebar thiếu Xác minh, Thông báo, Yêu cầu thuê, Tin nhắn
- "Quyên góp của tôi" trong sidebar trỏ `/profile/donations`, còn trong menu avatar trỏ `/donations`.

**Về mobile và khả năng tiếp cận (D):**
- Nút thao tác hàng ~32px, dưới mức 44px (`my-listings.css:273`). Tab mua/bán cao `h-9` = 36px (`purchase-orders-page.tsx:57`). Phân trang `h-9` (`:139,150`).
- Chữ quá nhỏ: 74 chỗ `text-xs` (12px) trong các trang/feature user, 26 chỗ `text-[11px]`, 6 chỗ `text-[10px]`. Mã đơn 13px (`rentals.css:258`).
- Chỉ báo "cần làm" của đơn thuê là "vạch đồng" bên trái hàng (`rental-requests-page.tsx:38,150`), có kèm chữ nên vẫn chấp nhận được. Đơn mua chỉ dùng màu cam `text-amber-700` cỡ 12px.
- Điểm tốt: có skip-link (`site-layout.tsx:15`), breadcrumb có `aria-label`, `aria-current`, empty state có hành động. Không thấy bảng antd tràn ngang trên trang user.

---

## 3. Component/pattern dùng chung với admin cần tách cho user

| Component / pattern | Admin dùng ở | User đang dùng ở | Đề xuất |
|---|---|---|---|
| Sidebar dọc cố định (`AppSidebar`, ý tưởng giống `Layout.Sider`) | `AdminLayout.tsx:38` | `AccountLayout` → 21 trang | Bỏ khỏi khu user, dùng `SiteLayout` + điều hướng phụ dạng chip/tab ngang |
| `StatusTabs` (antd `Tabs` + `Badge` đếm, `showZero`) | 7 trang hàng đợi admin | `my-donations-page`, `my-donation-requests-page` | Tạo `UserFilterChips` (chip bo tròn, không hiện số 0) |
| `StatusTag` (antd `Tag`) | ~15 file admin | Trang quyên góp, `completed-donation-card` | Tạo `UserStatusPill` có icon + câu dễ hiểu ("Đang giao tới bạn") |
| `DonationTimeline` | `AdminDonationRequestDetailPage` | Chi tiết quyên góp / yêu cầu nhận | Bản user: stepper ngang 3–4 bước, timeline chi tiết thu gọn |
| `Descriptions` (`OrganizationDetails`, `DonationParties`) | `OrganizationsPage` admin | Trang tổ chức công khai | Bản user: thẻ có logo/ảnh + vài dòng chính |
| Thẻ KPI (`ListingStats`, `Stat`) | Pattern dashboard | `/listings`, `/profile/donations` | Bỏ, hoặc gộp số đếm vào chip lọc |
| Mã đơn/mã tin hiển thị nổi | Hàng đợi admin | Mọi danh sách đơn/tin/phiếu | Chuyển xuống dòng phụ hoặc vào trang chi tiết ("Mã đơn" để sao chép khi cần hỗ trợ) |
| `antd Pagination` | Mọi trang admin | Đơn thuê, ví, quyên góp | Nút "Xem thêm" (đã có ở `donation-history-page.tsx:146`) |
| Tiêu đề "Quản lý ..." | Admin menu | `my-listings-page.tsx:65`, `donation-history-page.tsx:90` | Đổi giọng: "Đồ chơi bạn đã đăng", "Xem các phiếu" |

---

## 4. Đề xuất cải thiện (theo thứ tự ưu tiên)

### P1. Thống nhất khung: mọi trang user dùng `SiteLayout` (mức Cao)
- **Hiện trạng:** 21 trang dùng `AccountLayout` (sidebar, không header). Trên mobile không có điều hướng (`account-layout.tsx:17-23`).
- **Đề xuất:** bọc các trang tài khoản bằng `SiteLayout`, giữ nguyên header (tìm kiếm, chuông, chat, đăng đồ). Thêm một thanh điều hướng phụ ngang, cuộn được, dạng chip: *Đơn thuê · Đơn mua · Đồ của tôi · Quyên góp · Ví · Yêu thích*. Trên desktop, nếu cần, có thể giữ một cột menu nhẹ nằm **trong** container `max-w-6xl`, không cố định sát mép màn hình.
- **File:** `layouts/account/account-layout.tsx`, `account-layout.css`, `components/ui/app-sidebar.tsx`, `styles/components.css:49-100`; danh sách đầy đủ trong `grep -l AccountLayout pages/`.
- **Ví dụ:** `/wallet` 375px → header site + chip "Ví" đang sáng → thẻ số dư.

### P2. Thanh tab dưới cho mobile (mức Cao)
- **Hiện trạng:** mọi điều hướng nằm trong drawer/menu avatar 12 mục.
- **Đề xuất:** bottom nav 5 mục chỉ hiện dưới 768px: *Trang chủ · Tìm · Đăng đồ (+) · Đơn của tôi · Tài khoản*, kèm badge ở Đơn và Tài khoản. Mỗi mục cao ít nhất 56px, có icon + nhãn.
- **File:** mới `layouts/site/site-bottom-nav.tsx`, `site-layout.tsx`, `site-layout.css`.

### P3. Danh sách đơn thuê/mua: hàng dữ liệu → thẻ có ảnh + bước tiếp theo (mức Cao)
- **Hiện trạng:** mã → badge → tên; ảnh 52–64px; desktop chia 5 cột (`rentals.css:2279`).
- **Đề xuất:** thẻ gồm ảnh 96px (mobile) / 120px (desktop), **tên đồ chơi lên đầu**, một câu trạng thái thân thiện ("Chủ đồ đã đồng ý, bạn thanh toán trước 18:00 nhé"), stepper mini 4 chấm, và **1 nút chính** ngay trên thẻ (Thanh toán / Xác nhận đã nhận). Mã đơn chuyển xuống dòng phụ 12px màu nhạt.
- **File:** `pages/rental-requests-page.tsx:135-183`, `pages/purchase-orders-page.tsx:98-131`, `features/rentals/rentals.css:193-260,2236-2285`.
- **Ví dụ:** "Đơn thuê: hàng 5 cột → card có ảnh + stepper `Đã gửi → Đã duyệt → Đang thuê → Đã trả`".

### P4. Chi tiết đơn thuê: stepper tiến độ lên đầu trang (mức Cao)
- **Hiện trạng:** chỉ có badge + đồng hồ ở đầu; lịch sử timeline nằm cuối trang (`rental-request-detail-page.tsx:464-469`).
- **Đề xuất:** dưới tiêu đề đặt stepper ngang (mobile: dọc, gọn) khoảng 6 mốc: Gửi yêu cầu → Chủ đồ duyệt → Thanh toán → Nhận đồ → Trả đồ → Hoàn cọc. Ngay dưới là **1 hộp "Việc của bạn bây giờ"** (đang nằm trong `DecisionPanel` ở aside, nên chuyển vào cột chính trên mobile). Khối tiền và lịch sử chi tiết thu gọn vào `<details>` "Xem chi tiết".
- **File:** `pages/rental-request-detail-page.tsx:349-471`, `features/rentals/components/rental-timeline.tsx`, có thể tái dùng ý tưởng `features/purchases/components/purchase-progress.tsx`.

### P5. Trang "Tin đăng của tôi": bỏ KPI, gọn nút (mức Cao)
- **Hiện trạng:** 5 thẻ KPI (`listing-stats.tsx`), tối đa 5 nút ~32px mỗi hàng.
- **Đề xuất:** đổi thành lưới thẻ có ảnh lớn giống `/favorites`. Số đếm gộp vào chip lọc ("Đang hiển thị · 8"). Trên thẻ chỉ giữ 1 nút chính (Sửa); các thao tác Ẩn/Hiện/Xoá đưa vào menu "⋯" (antd `Dropdown`), cao ít nhất 44px. Đổi lead thành "Đồ chơi bạn đang cho thuê, bán hoặc tặng".
- **File:** `pages/my-listings-page.tsx:61-78`, `features/toy-listings/components/listing-stats.tsx`, `my-listing-row.tsx:121-186`, `my-listings.css:28-30,129-131,272-274`.

### P6. Tách `StatusTabs`/`StatusTag` cho user (mức TB)
- **Hiện trạng:** trang quyên góp dùng component hàng đợi của admin.
- **Đề xuất:** dùng antd `Segmented` hoặc chip Tailwind bo tròn hoàn toàn, chỉ hiện số khi > 0. Dùng pill trạng thái có icon, viết bằng ngôn ngữ người dùng.
- **File:** mới `components/user/filter-chips.tsx`, `components/user/status-pill.tsx`; sửa `pages/my-donations-page.tsx`, `pages/my-donation-requests-page.tsx`, `features/donations/components/completed-donation-card.tsx`. **Không sửa** `components/common/*` vì admin vẫn dùng.

### P7. Checkout ra khỏi khu tài khoản và có bước (mức TB)
- **Hiện trạng:** `/toys/:id/buy` nằm trong `AccountLayout` với mục "Đơn mua bán" sáng.
- **Đề xuất:** khung site tối giản (chỉ logo + "Quay lại món đồ"); thanh 3 bước *Địa chỉ → Thanh toán → Xong*; thẻ tóm tắt món đồ (ảnh lớn) dính dưới đáy màn mobile kèm nút "Thanh toán {giá}".
- **File:** `pages/purchase-checkout-page.tsx:170-300`.

### P8. Chuẩn hoá từ ngữ (mức TB, công ít)
| Hiện tại | Đề xuất |
|---|---|
| "Cổng phụ huynh" (`app-sidebar.tsx:84`) | bỏ, hoặc "Góc của bạn" |
| "Quản lý toàn bộ đồ chơi..." (`my-listings-page.tsx:65`) | "Đồ chơi bạn đang cho thuê, bán hoặc tặng" |
| "Quản lý phiếu" (`donation-history-page.tsx:90`) | "Xem phiếu quyên góp" |
| "Chế độ: Tạo tin mới" (`toy-listing-editor-page.tsx:97`) | bỏ |
| "Chờ kiểm duyệt · Đang chờ Quản trị viên" (`listing-stats.tsx:7`) | "Đang chờ ToyFlow xem qua (thường < 24h)" |
| "Duyệt yêu cầu dựa trên điểm tin cậy..." (`rental-requests-page.tsx:49`) | "Có người muốn thuê đồ của bạn, xem và trả lời nhé" |

### P9. Tap target và cỡ chữ (mức TB)
- Nút, tab, phân trang tối thiểu 44px (`min-h-11`). Thân bài tối thiểu 14px, chữ phụ tối thiểu 12px; bỏ `text-[10px]` và `text-[11px]` trong khu user.
- **File:** `my-listings.css:273`, `purchase-orders-page.tsx:57,139,150`, `rentals.css` (chỗ có font-size 11–13px).

### P10. Hợp nhất hệ token (mức TB, nền tảng cho P1–P9)
- Gộp `site-*` và `tf-*` thành một bộ token user duy nhất. Đồng bộ `theme-provider.tsx` `colorPrimary` với token đó. `StatusTabs` không đọc `palette` admin nữa. Admin giữ `styles/palette.ts` riêng.
- **File:** `index.css:29-78`, `contexts/theme-provider.tsx:9-40`, `layouts/account/account-layout.css:31-52`.

---

## 5. Định hướng thiết kế chung cho phía user

Mục tiêu: **"ấm áp, vui, đáng tin"**, khác hẳn admin (teal trung tính, sidebar tối, mật độ dày).

| Yếu tố | User (đề xuất) | Admin (giữ nguyên) |
|---|---|---|
| Màu chính | Cam san hô ấm `#F26B4F` (CTA), hover `#D9553B` | Teal `#2f7d6d` |
| Màu phụ | Xanh lá mint `#2BA37B` (thuê/an tâm), vàng nắng `#FFC94D` (điểm nhấn, badge "Mới") | Cam `#f2a541` |
| Nền | Kem `#FFF8F1`, thẻ trắng; khối nhấn hồng đào `#FFE9DF` | Xám lạnh `#f5f7fa` |
| Chữ | `#2B2420` (nâu đen ấm), phụ `#6B5E57` (≥4.5:1 trên nền kem) | `#1f2933` |
| Màu theo loại tin | Thuê = mint, Mua = cam, Tặng = tím nhạt `#8C6BE0`, dùng nhất quán trên thẻ/chip/stepper | — |
| Typography | **Be Vietnam Pro** cho toàn bộ, tiêu đề 700; bỏ Playfair (serif nghiêm túc). Thang chữ 14/16/18/22/28/36, thân bài 16px trên mobile | Segoe UI 14px |
| Bo góc | Thẻ 20px, nút **bo tròn hoàn toàn** (pill), ảnh 16px, chip pill | 8px |
| Khoảng cách | Nhịp 8px; giữa các section 32–48px; padding thẻ 16px (mobile) / 20–24px (desktop); một màn chỉ có 1 CTA chính | Dày, 12–16px |
| Đổ bóng | Bóng mềm, ấm: `0 8px 24px -12px rgb(242 107 79 / .25)` khi hover thẻ | Viền phẳng |
| Ảnh | Ảnh đồ chơi chiếm 50–60% thẻ, tỉ lệ 4:3, nền sáng; ảnh đời thường (trẻ chơi, gia đình) ở hero/empty state; empty state có minh hoạ đơn giản thay vì icon xám | Thumbnail nhỏ |
| Icon | Lucide nét 2px, bo tròn (đang dùng, giữ) | antd icons |
| Giọng văn | Ngôi "bạn", câu ngắn, nói bước tiếp theo ("Còn 2 giờ để thanh toán"), ẩn mã kỹ thuật | Trung tính, mã ID |
| Điều hướng | Header + bottom nav mobile + chip phụ; không sidebar | Sidebar tối |

Cách áp dụng với antd (không thay thư viện): `ConfigProvider` phía user dùng `token: { colorPrimary, borderRadius: 14, fontSize: 15, controlHeight: 44 }` và `components: { Button: { borderRadius: 999 }, Segmented: {...}, Steps: {...} }`. Admin vẫn bọc `ConfigProvider` riêng với `inherit: false` như hiện tại (`AdminLayout.tsx:36`), nên hai khu tách biệt sẵn.

---

## 6. Câu hỏi còn bỏ ngỏ

1. Ảnh chụp 375/1440px: có MongoDB local (replica set) và tài khoản mẫu có dữ liệu đơn thuê/mua để chụp không? Không nên chạy backend với `server/.env` đang trỏ DB dùng chung, vì các job định kỳ sẽ ghi vào đó.
2. Bảng màu: giữ navy/vàng hiện tại (có thể đã thống nhất với nhóm/GVHD) hay chấp nhận chuyển sang tông ấm như mục 5? Mọi đề xuất bố cục (P1–P9) đều áp dụng được với cả hai bảng màu.
3. Desktop: bỏ hẳn sidebar, hay giữ một menu cột nhẹ nằm trong container (không cố định, không thay header)?
4. Admin có cần xem "Tất cả đơn thuê" qua trang user không (`rental-requests-page.tsx:65-73,196`)? Nếu chuyển phần này sang khu admin thì trang user sẽ gọn hơn.
5. Có muốn chuyển menu "Quyên góp" trên header từ mục neo trang chủ (`/#do-choi-quyen-gop`) sang một trang riêng không?
