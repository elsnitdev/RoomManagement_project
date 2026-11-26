import { useState } from "react";
import { FileText } from "lucide-react";
import { useApiQuery } from "../../hooks/useApiQuery";
import { contractApi } from "../../services/api/contractApi";
import { Feedback, Pagination } from "../property/ManagementUi";

const statusLabels = {
  Draft: "Bản nháp",
  PendingTenantConfirmation: "Chờ người thuê xác nhận",
  PendingOperatorConfirmation: "Chờ chủ trọ đối ký",
  PendingStart: "Chờ ngày bắt đầu",
  PendingCancelSettlement: "Chờ xử lý hủy và cọc",
  Active: "Đang hiệu lực",
  PendingMoveOut: "Chờ bàn giao",
  PendingSettlement: "Chờ tất toán",
  Expired: "Hết hạn",
  Terminated: "Đã kết thúc",
  Cancelled: "Đã hủy",
};

const formatDate = (value) => {
  return value ? value.split("-").reverse().join("/") : "-";
};

export default function RoomContractHistory({ propertyId, roomId, userId }) {
  const [page, setPage] = useState(1);
  const query = useApiQuery(
    `room-contract:${userId}:${propertyId}:${roomId}:${page}`,
    () => contractApi.listByRoom(propertyId, roomId, page),
    { ttlMs: 0 },
  );

  const response = query.data;
  const contracts = response?.data ?? [];
  console.log(contracts);
  const isLoading =
    query.isLoading || Boolean(response && response.meta.page !== page);
  return (
    <section
      className="content-card rd-card"
      aria-labelledby="rd-contracts-title"
    >
      <div className="rd-card__heading">
        <FileText size={20} aria-hidden="true" />
        <h2 id="rd-contracts-title">Lịch sử hợp đồng</h2>
      </div>

      {query.error ? (
        <Feedback error={query.error} onRetry={query.reload} />
      ) : isLoading ? (
        <p className="rd-empty" role="status">
          Đang tải lịch sử hợp đồng...
        </p>
      ) : contracts.length === 0 ? (
        <p className="rd-empty">Phòng chưa có hợp đồng.</p>
      ) : (
        <>
          <div
            className="rd-meter-table-wrap"
            role="region"
            aria-labelledby="rd-contracts-title"
            tabIndex={0}
          >
            <table className="rd-meter-table">
              <thead>
                <tr>
                  <th scope="col">Mã hợp đồng</th>
                  <th scope="col">Ngày bắt đầu</th>
                  <th scope="col">Ngày hết hạn</th>
                  <th scope="col">Ngày bàn giao</th>
                  <th scope="col">Trạng thái</th>
                </tr>
              </thead>
              <tbody>
                {contracts.map((contract) => (
                  <tr key={contract.id}>
                    <td>
                      <a
                        href={`#/landlord/contracts/${propertyId}/${contract.id}`}
                      >
                        {contract.contractCode}
                      </a>
                    </td>
                    <td>{formatDate(contract.startDate)}</td>
                    <td>{formatDate(contract.endDate)}</td>
                    <td>{formatDate(contract.handoverOn)}</td>
                    <td>{statusLabels[contract.status] ?? contract.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination page={page} meta={response.meta} onChange={setPage} />
        </>
      )}
    </section>
  );
}
