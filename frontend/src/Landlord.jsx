import TenantManager from "./TenantManager";
import TenantDetailPage from "./pages/TenantDetailPage";
import LandlordRequestsPage from "./pages/LandlordRequestsPage";
import LandlordOverview from "./components/LandlordOverview";

export default function Landlord({
  page,
  roomId,
  selectedProperty,
  setSelectedProperty,
  navigate,
  notify,
}) {
  if (page === "tenants")
    return roomId ? (
      <TenantDetailPage tenantId={roomId} navigate={navigate} />
    ) : (
      <TenantManager navigate={navigate} notify={notify} />
    );
  if (page === "requests")
    return <LandlordRequestsPage notify={notify} navigate={navigate} />;
  return (
    <LandlordOverview
      selectedProperty={selectedProperty}
      setSelectedProperty={setSelectedProperty}
      navigate={navigate}
    />
  );
}
