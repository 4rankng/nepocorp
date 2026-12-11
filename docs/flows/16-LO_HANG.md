# 16 — Lô hàng (Shipment) và liên kết Chuyến

> NEPO-61 — module quản lý lô hàng biển: mã tự động, thông tin biển, chứng từ, chi phí, giấy báo nợ và gắn chuyến vào lô.

---

## 1. Tổng quan

Lô hàng (shipment) là **đối tượng cha** của side vận tải biển: một lô gom booking, tờ khai hải quan, chứng từ, chi phí, các chuyến xe kéo cont và giấy báo nợ của cùng một lô hàng cho một khách hàng.

| Khái niệm | Lưu trữ | Ghi chú |
|---|---|---|
| Lô hàng | `shipments` | mã tự động, thông tin biển, tờ khai HQ |
| Chứng từ | `shipment_documents` | file PDF/ảnh lưu trên đĩa (`shipments/<id>/...`), row chỉ đăng ký |
| Chi phí lô | `shipment_costs` | 6 nhóm phí FeeGroup, thu/ trả NCC, VND/USD, "chờ hóa đơn" |
| Chuyến liên quan | `trips.shipment_id` | chi phí chạy xe tự động trừ vào lợi nhuận lô |
| Giấy báo nợ | `billing_documents.shipment_id` | một báo nợ chính/lô (partial unique index) |

## 2. Mã lô tự động

Định dạng `[Mã KH][Năm][STT]` — ví dụ **MCT26026** = MCT + năm 26 + số thứ tự 026.

- Tiền tố = `shortName` của khách hàng (bỏ dấu, đ→D, chỉ A–Z0–9, tối đa 6 ký tự, tối thiểu 2). Khách **chưa có** tên viết tắt hợp lệ → hệ thống **tự sinh Mã KH từ tên pháp lý** (bỏ từ loại hình công ty — "Công ty TNHH", "Cổ phần"…; trùng tiền tố với khách khác → thêm số thứ tự: `BETALO` → `BETAL2`) và lưu lại vào khách hàng; **không chặn tạo lô**. Đổi Mã KH chủ đích vẫn làm trong cấu hình khách hàng.
- Mã KH là mã **nội bộ**: không có thông báo/trường nào trên web nêu tên "Mã KH". Nếu tên pháp lý cũng không suy ra được tiền tố: **Giao nhận (FORWARDER)** vẫn tạo được lô với tiền tố dự phòng suy từ id khách (không lưu vào tên viết tắt); vai trò nội bộ (Admin/Quản lý) nhận lỗi nhắc cập nhật **tên viết tắt** trong cấu hình khách hàng.
- STT theo **tiền tố + năm**, cấp phát trong transaction với advisory lock — hai lô tạo đồng thời không trùng số. Nếu một khách có >999 lô/năm, STT tự mở rộng 4 chữ số (không cắt cụt).
- Không thể **đổi khách hàng** của lô sau khi tạo (mã gắn với Mã KH).

## 3. Thông tin biển (lô)

Hãng tàu, Số Booking, Số B/L, Tàu/Chuyến, POL/POD, ETD/ETA, Cut-off, Số cont/Seal (dạng tự do; số cont/seal chính xác từng chuyến vẫn nằm ở `trip_containers`/`trip_container_seals`), Tờ khai HQ (số + ngày), Loại hình **Xuất/Nhập** (`flowType` — quyết định thứ tự phí trên báo nợ).

## 4. Chứng từ

Upload trực tiếp trên chi tiết lô: **B/L, C/O, Kiểm dịch, Hun trùng, Booking, Tờ khai, Khác**. PDF/JPG/PNG/WEBP ≤15MB, lưu nguyên bản (không re-encode), tải xuống lại đúng file gốc. Xóa chứng từ cho phép (sai upload), xóa lô thì không có endpoint.

## 5. Chi phí lô và lợi nhuận

Mỗi dòng chi phí mang: nhóm FeeGroup (Cước biển / Nộp hộ hãng tàu / DV Hải quan / DV Chứng từ / Cước bộ / Nâng hạ / Khác), chiều **Thu khách** hay **Trả NCC**, Dịch vụ/Nộp hộ, VND (số nguyên) hoặc USD (giữ fxAmount + tỷ giá, VND được server làm tròn), VAT, và cờ **Chờ hóa đơn** (in không có số tiền trên báo nợ, không vào tổng).

**Lợi nhuận lô** (thẻ chi tiết + `/api/shipments/:id/costs/register`):

```
Lợi nhuận = Doanh thu (Σ giấy báo nợ của lô, gồm VAT)
          − Chi trả NCC (Σ direction=SUPPLIER, trừ dòng chờ hóa đơn)
          − Chi chạy xe (Σ totalCost chuyến OWN / externalFreightCost chuyến EXTERNAL, trừ chuyến đã hủy)
```

Chi phí chạy xe **không** nhập tay — chuyến gắn lô tự động cộng vào. Nhóm "Nộp hộ hãng tàu" chỉ dùng đối soát (đã nằm trong Trả NCC).

## 6. Gắn chuyến vào lô

- Cột **MÃ LÔ HÀNG** ở Sổ chuyến (`/trips`) + ô chọn lô ở tạo/sửa chuyến; chỉnh sửa dùng `PATCH /api/trips/:id/shipment` (null = gỡ).
- Ràng buộc: chuyến chưa chốt/hủy; lô phải **cùng khách hàng** với chuyến.
- Chuyến đường bộ/thủy không gắn lô giữ nguyên sổ Tháng+Chuyến như cũ.

## 7. Phân quyền (4 vai trò)

| Vai trò | Lô hàng | Chứng từ | Chi phí / Doanh thu lô | Chuyến | Giấy báo nợ |
|---|---|---|---|---|---|
| **Ops biển** (FORWARDER) | tạo/sửa | tải lên/xóa | tạo/sửa/xóa dòng **Trả NCC** (chi phí); dòng **Thu khách**, tổng thu khách và lợi nhuận lô **ẩn** (API không trả) | — (chỉ xem lô) | ẩn |
| **Điều xe** (DISPATCHER) | xem | xem | chỉ xem dòng **Trả NCC**; dòng **Thu khách**, tổng thu khách và lợi nhuận lô **ẩn** | tạo/sửa chi phí, gắn lô (không xem/sửa doanh thu) | — |
| **Kế toán** (ACCOUNTANT) | xem | xem | tạo/sửa/xóa dòng **Thu khách** (doanh thu) và **Trả NCC** (không giới hạn) | số liệu đầy đủ | **tạo + chốt** |
| **Admin** (ADMIN) | toàn quyền | toàn quyền | toàn quyền | toàn quyền | **sửa báo nợ đã phát hành (có log audit)** |

- Casbin resource `shipments`: MANAGER/FORWARDER `read`/`write`/`delete`; ACCOUNTANT `read`/`write`/`delete` (route-level `requireRoles` giữ lô master + chứng từ chỉ thuộc `SHIPMENT_WRITE_ROLES`, mở `POST/PUT/DELETE /:id/costs` cho kế toán; service chặn `FORWARDER` mọi thao tác tạo/sửa/xóa trên dòng `direction=CUSTOMER`); DISPATCHER `read`; ADMIN wildcard.
- **PUT/DELETE `/api/finance/billing-documents/:id` giờ chỉ còn ADMIN** (trước đây MANAGER/ACCOUNTANT cũng sửa được) — thay đổi hành vi có chủ đích theo yêu cầu NEPO-61. Mọi sửa đều qua audit log tiếng Việt có sẵn.

## 8. API chính

| Method | Path | Ghi chú |
|---|---|---|
| GET/POST | `/api/shipments` | danh sách (search mã lô/booking/B/L/khách) / tạo |
| GET/PUT | `/api/shipments/:id` | chi tiết (documents, costs, trips, profit, báo nợ) / sửa. OPS nhận `costs` chỉ dòng Trả NCC, `costSummary` (Chi trả NCC, Chi chạy xe), `trips[]` không có `revenue`/`grossProfit`; không có `profit` và `billingDocuments` |
| POST/DELETE | `/api/shipments/:id/documents[/:docId]` | upload multipart / xóa |
| GET | `/api/shipments/:id/documents/:docId/file` | tải file gốc |
| POST/PUT/DELETE | `/api/shipments/:id/costs[/:costId]` | chi phí |
| GET | `/api/shipments/:id/costs/register` | bảng chi phí theo lô (nhóm FeeGroup + chi chạy xe). OPS chỉ nhận dòng Trả NCC, không có `collectTotal`/`totals.collect` |
| PATCH | `/api/trips/:id/shipment` | gắn/gỡ chuyến |

## 9. QA checklist

1. Tạo lô cho khách có shortName → mã đúng mẫu `MCT26026`, tạo tiếp → STT +1; khách khác → STT riêng từ 001.
2. Khách thiếu tên viết tắt → tạo lô vẫn thành công, Mã KH tự sinh từ tên (trùng → thêm số thứ tự) và lưu vào khách hàng.
3. Upload chứng từ PDF → tải xuống lại đúng file; xóa → mất khỏi danh sách.
4. Thêm chi phí thu khách 30tr + trả NCC 1tr + chờ hóa đơn 5tr + chuyến 18tr → lợi nhuận = −19tr (chờ hóa đơn không vào tổng).
5. Gắn chuyến khách khác → lỗi 400; gắn chuyến đã chốt → lỗi 400; gỡ lô → cột MÃ LÔ HÀNG trống.
6. Kế toán sửa báo nợ đã phát hành → 403; Admin sửa → thành công + có dòng audit.
7. FORWARDER thấy menu Lô hàng (tạo/sửa được); DISPATCHER thấy menu mới ở lane NEPO-63; DRIVER không thấy.
8. FORWARDER mở 'Thêm lô hàng' → dropdown Khách hàng có danh sách (bootstrap không trả mảng rỗng cho role này); driver/fleet catalog vẫn bị trim; portal role không gọi `/api/pricing-tables` (đã gate theo `config:read`, hết 403).
