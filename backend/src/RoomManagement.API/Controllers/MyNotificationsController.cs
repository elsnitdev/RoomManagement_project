using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using RoomManagement.API.Common;
using RoomManagement.API.Contracts.Common;
using RoomManagement.Data;
using RoomManagement.Domain.Constants;
using RoomManagement.Domain.Entities;

namespace RoomManagement.API.Controllers;

[ApiController]
[Authorize]
[Route("api/me/notifications")]
public sealed class MyNotificationsController : ControllerBase
{
    private readonly RoomManagementDbContext _db;

    public MyNotificationsController(RoomManagementDbContext db)
    {
        _db = db;
    }

    [HttpGet]
    public async Task<IActionResult> List(
        [FromQuery] bool unreadOnly = false,
        [FromQuery] string? category = null,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 20,
        CancellationToken ct = default)
    {
        var userId = User.FindFirst("sub")?.Value;
        if (string.IsNullOrEmpty(userId))
            return Forbid();

        // Chuẩn hóa và kiểm tra hợp lệ tham số lọc theo danh mục thông báo
        var normalizedCategory = string.IsNullOrWhiteSpace(category)
            ? NotificationCategories.All
            : category.Trim().ToLowerInvariant();
        if (!NotificationCategories.IsValid(normalizedCategory))
        {
            return BadRequest(ProblemDetailsHelper.Create(
                StatusCodes.Status400BadRequest,
                "Danh mục thông báo không hợp lệ",
                "Giá trị category không được hỗ trợ.",
                "INVALID_NOTIFICATION_CATEGORY"));
        }

        var validPage = page > 0 ? page : 1;
        var validPageSize = pageSize is > 0 and <= 100 ? pageSize : 20;

        var query = _db.UserNotifications.AsNoTracking().Where(n => n.UserId == userId);
        if (unreadOnly)
            query = query.Where(n => !n.IsRead);

        // Áp dụng bộ lọc nhóm loại thông báo trên DB để đảm bảo tổng số bản ghi và phân trang chính xác
        query = ApplyCategoryFilter(query, normalizedCategory);

        var total = await query.CountAsync(ct);
        var rawItems = await query
            .OrderByDescending(n => n.CreatedAt)
            .ThenByDescending(n => n.Id)
            .Skip((validPage - 1) * validPageSize)
            .Take(validPageSize)
            .Select(n => new
            {
                n.Id,
                n.Type,
                n.Title,
                n.Message,
                n.ContractId,
                n.InvoiceId,
                n.RequestId,
                n.PropertyId,
                n.ActorUserId,
                n.EmailStatus,
                n.IsRead,
                n.ReadAt,
                n.CreatedAt
            })
            .ToListAsync(ct);

        var actorIds = rawItems
            .Where(n => !string.IsNullOrWhiteSpace(n.ActorUserId))
            .Select(n => n.ActorUserId!)
            .Distinct(StringComparer.Ordinal)
            .ToArray();

        var actorRows = actorIds.Length == 0
            ? []
            : await _db.Users.AsNoTracking()
                .Where(u => actorIds.Contains(u.Id))
                .Select(u => new { u.Id, u.FullName, u.UserName, u.Role })
                .ToListAsync(ct);

        var actorMap = actorRows.ToDictionary(
            u => u.Id,
            u => (
                Name: !string.IsNullOrWhiteSpace(u.FullName) ? u.FullName! : u.UserName,
                Role: u.Role
            ),
            StringComparer.Ordinal);

        var propertyIds = rawItems
            .Where(n => n.PropertyId.HasValue)
            .Select(n => n.PropertyId!.Value)
            .Distinct()
            .ToArray();

        var propertyMap = propertyIds.Length == 0
            ? new Dictionary<Guid, string>()
            : await _db.Properties.AsNoTracking()
                .Where(p => propertyIds.Contains(p.Id))
                .ToDictionaryAsync(p => p.Id, p => p.Name, ct);

        var items = rawItems.Select(n =>
        {
            string? senderName = null;
            string? senderRole = null;
            if (!string.IsNullOrWhiteSpace(n.ActorUserId) &&
                actorMap.TryGetValue(n.ActorUserId!, out var actor))
            {
                senderName = actor.Name;
                senderRole = actor.Role;
            }

            var propertyName = n.PropertyId.HasValue
                ? propertyMap.GetValueOrDefault(n.PropertyId.Value)
                : null;
            return new
            {
                n.Id,
                n.Type,
                n.Title,
                n.Message,
                n.ContractId,
                n.InvoiceId,
                n.RequestId,
                n.PropertyId,
                PropertyName = propertyName,
                n.ActorUserId,
                SenderName = senderName,
                SenderRole = senderRole,
                n.EmailStatus,
                n.IsRead,
                n.ReadAt,
                n.CreatedAt
            };
        }).Cast<object>().ToList();

        return Ok(new PageResponse<object>(
            items,
            new PageMeta(validPage, validPageSize, total, (int)Math.Ceiling((double)total / validPageSize))));
    }

    [HttpGet("unread-count")]
    public async Task<IActionResult> UnreadCount(CancellationToken ct)
    {
        var userId = User.FindFirst("sub")?.Value;
        if (string.IsNullOrEmpty(userId)) return Forbid();
        var count = await _db.UserNotifications.AsNoTracking()
            .CountAsync(n => n.UserId == userId && !n.IsRead, ct);
        return Ok(new ApiResponse<object>(new { count }));
    }

    [HttpPost("{id:guid}/read")]
    public async Task<IActionResult> MarkRead(Guid id, CancellationToken ct)
    {
        var userId = User.FindFirst("sub")?.Value;
        if (string.IsNullOrEmpty(userId))
            return Forbid();

        var now = DateTime.UtcNow;
        var requestId = await _db.UserNotifications.AsNoTracking()
            .Where(n => n.Id == id && n.UserId == userId).Select(n => n.RequestId)
            .SingleOrDefaultAsync(ct);
        var updated = await _db.UserNotifications
            .Where(n => n.Id == id && n.UserId == userId && !n.IsRead)
            .ExecuteUpdateAsync(s => s
                .SetProperty(n => n.IsRead, true)
                .SetProperty(n => n.ReadAt, now), ct);

        if (updated == 0)
        {
            var exists = await _db.UserNotifications.AsNoTracking().AnyAsync(n => n.Id == id && n.UserId == userId, ct);
            if (!exists)
                return NotFound();
        }
        if (requestId is { } sourceId)
            await _db.RequestRecipients.Where(r => r.RequestId == sourceId && r.ReceiverUserId == userId && !r.IsRead)
                .ExecuteUpdateAsync(s => s.SetProperty(r => r.IsRead, true)
                    .SetProperty(r => r.ReadAt, now), ct);

        return Ok(new ApiResponse<object>(new { id, isRead = true }));
    }

    [HttpPost("read-all")]
    public async Task<IActionResult> MarkAllRead(CancellationToken ct)
    {
        var userId = User.FindFirst("sub")?.Value;
        if (string.IsNullOrEmpty(userId))
            return Forbid();

        var now = DateTime.UtcNow;
        await _db.UserNotifications
            .Where(n => n.UserId == userId && !n.IsRead)
            .ExecuteUpdateAsync(s => s
                .SetProperty(n => n.IsRead, true)
                .SetProperty(n => n.ReadAt, now), ct);
        var requestIds = _db.UserNotifications.AsNoTracking()
            .Where(n => n.UserId == userId && n.RequestId != null).Select(n => n.RequestId);
        await _db.RequestRecipients.Where(r => r.ReceiverUserId == userId && requestIds.Contains(r.RequestId) && !r.IsRead)
            .ExecuteUpdateAsync(s => s.SetProperty(r => r.IsRead, true)
                .SetProperty(r => r.ReadAt, now), ct);

        return Ok(new ApiResponse<object>(new { readAll = true }));
    }

    // Ánh xạ nhóm loại thông báo khớp với thứ tự ưu tiên phân loại trên UI (invoice -> contract -> request -> system -> management)
    public static IQueryable<UserNotification> ApplyCategoryFilter(
        IQueryable<UserNotification> query,
        string category)
    {
        return category switch
        {
            NotificationCategories.Invoice => query.Where(n =>
                n.InvoiceId != null ||
                n.Type.ToLower().Contains("invoice") ||
                n.Type.ToLower().Contains("billing") ||
                n.Type.ToLower().Contains("payment")),

            NotificationCategories.Contract => query.Where(n =>
                !(n.InvoiceId != null ||
                  n.Type.ToLower().Contains("invoice") ||
                  n.Type.ToLower().Contains("billing") ||
                  n.Type.ToLower().Contains("payment")) &&
                (n.ContractId != null || n.Type.ToLower().Contains("contract"))),

            NotificationCategories.Request => query.Where(n =>
                !(n.InvoiceId != null ||
                  n.Type.ToLower().Contains("invoice") ||
                  n.Type.ToLower().Contains("billing") ||
                  n.Type.ToLower().Contains("payment")) &&
                !(n.ContractId != null || n.Type.ToLower().Contains("contract")) &&
                (n.Type.ToLower() == "tenantrequest" ||
                 (n.RequestId != null && !n.Type.ToLower().Contains("announcement")))),

            NotificationCategories.System => query.Where(n =>
                !(n.InvoiceId != null ||
                  n.Type.ToLower().Contains("invoice") ||
                  n.Type.ToLower().Contains("billing") ||
                  n.Type.ToLower().Contains("payment")) &&
                !(n.ContractId != null || n.Type.ToLower().Contains("contract")) &&
                !(n.Type.ToLower() == "tenantrequest" ||
                  (n.RequestId != null && !n.Type.ToLower().Contains("announcement"))) &&
                NotificationTypes.SystemTypes.Contains(n.Type)),

            NotificationCategories.Management => query.Where(n =>
                !(n.InvoiceId != null ||
                  n.Type.ToLower().Contains("invoice") ||
                  n.Type.ToLower().Contains("billing") ||
                  n.Type.ToLower().Contains("payment")) &&
                !(n.ContractId != null || n.Type.ToLower().Contains("contract")) &&
                !(n.Type.ToLower() == "tenantrequest" ||
                  (n.RequestId != null && !n.Type.ToLower().Contains("announcement"))) &&
                !NotificationTypes.SystemTypes.Contains(n.Type) &&
                NotificationTypes.ManagementTypes.Contains(n.Type)),

            _ => query
        };
    }
}
