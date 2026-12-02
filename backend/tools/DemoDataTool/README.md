# DemoDataTool

Công cụ nạp và dọn dữ liệu mẫu phục vụ test trên database `RoomManagement` (đọc chuỗi kết nối từ `backend/src/RoomManagement.API/appsettings.Local.json`). Cần chạy `dotnet ef database update` trước khi seed.

## Các lệnh

Chạy từ thư mục gốc dự án:

```powershell
# Nạp dữ liệu mẫu
dotnet run --project backend/tools/DemoDataTool -- seed

# Xem trạng thái dữ liệu mẫu
dotnet run --project backend/tools/DemoDataTool -- status

# Xóa toàn bộ dữ liệu mẫu đã nạp
dotnet run --project backend/tools/DemoDataTool -- reset

# Xóa và nạp lại nhanh bằng 1 lệnh
powershell -ExecutionPolicy Bypass -File backend/scripts/Refresh-DemoData.ps1
```

## Tài khoản mẫu

Mật khẩu được sinh tự động ở lần `seed` đầu tiên và lưu tại `backend/tools/DemoDataTool/.demo-password` (có thể đặt sẵn qua biến môi trường `ROOMMANAGEMENT_DEMO_PASSWORD` tối thiểu 12 ký tự).

| Tài khoản | Vai trò |
| --- | --- |
| `rm_demo_admin` | Admin |
| `rm_demo_landlord` | Chủ trọ (đã duyệt) |
| `rm_demo_landlord_pending` | Chủ trọ (chờ duyệt) |
| `rm_demo_tenant_a` – `rm_demo_tenant_d` | Người thuê |
