namespace RoomManagement.Domain.Constants;

public static class NotificationTypes
{
    public const string SystemBroadcast = "SystemBroadcast";
    public const string AdminLandlordBroadcast = "AdminLandlordBroadcast";
    public const string AdminDirectLandlord = "AdminDirectLandlord";

    public const string OperatorAllTenants = "OperatorAllTenants";
    public const string PropertyAnnouncement = "PropertyAnnouncement";
    public const string OperatorDirectTenant = "OperatorDirectTenant";

    // Legacy types preserved for compatibility with historical notifications
    public const string ManagerAnnouncement = "ManagerAnnouncement";
    public const string Announcement = "Announcement";

    // Nhóm thông báo gửi từ hệ thống / Admin
    public static readonly string[] SystemTypes =
    [
        SystemBroadcast,
        AdminLandlordBroadcast,
        AdminDirectLandlord
    ];

    // Nhóm thông báo gửi từ Chủ trọ / Ban quản lý
    public static readonly string[] ManagementTypes =
    [
        OperatorAllTenants,
        PropertyAnnouncement,
        OperatorDirectTenant,
        ManagerAnnouncement,
        Announcement
    ];

    public static readonly string[] ManualSentTypes =
    [
        SystemBroadcast,
        AdminLandlordBroadcast,
        AdminDirectLandlord,
        OperatorAllTenants,
        PropertyAnnouncement,
        OperatorDirectTenant,
        ManagerAnnouncement,
        Announcement
    ];
}

// Danh mục lọc thông báo dùng chung cho API và phân loại hộp thư đến
public static class NotificationCategories
{
    public const string All = "all";
    public const string Invoice = "invoice";
    public const string Contract = "contract";
    public const string Request = "request";
    public const string Management = "management";
    public const string System = "system";

    public static readonly string[] Filterable =
    [
        All,
        Invoice,
        Contract,
        Request,
        Management,
        System
    ];

    public static bool IsValid(string category) =>
        Filterable.Contains(category, StringComparer.OrdinalIgnoreCase);
}
