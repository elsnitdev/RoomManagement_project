export const REQUEST_TITLE_LABELS = Object.freeze({
  Repair: "Sửa chữa thiết bị / Cơ sở vật chất",
  Report: "Báo cáo sự cố",
  ContractCancellation: "Yêu cầu hủy hợp đồng",
  Fix: "Khắc phục sự cố điện nước và dịch vụ",
});

export function isRequestTitleCode(title) {
  return Object.hasOwn(REQUEST_TITLE_LABELS, title);
}

export function getRequestDisplayTitle(title) {
  return isRequestTitleCode(title) ? REQUEST_TITLE_LABELS[title] : title;
}

export function matchesRequestTitleFilter(title, filter) {
  if (!filter) return true;
  return filter === "other" ? !isRequestTitleCode(title) : title === filter;
}

export function getNotificationDisplayTitle(notification) {
  return notification.type?.toLowerCase() === "tenantrequest"
    ? getRequestDisplayTitle(notification.title)
    : notification.title;
}
