import { HostRouteBootstrapBoundary } from "@/components/host-route-bootstrap-boundary";
import { TicketsScreen } from "@/screens/tickets-screen";

export default function TicketsRoute() {
  return (
    <HostRouteBootstrapBoundary>
      <TicketsScreen />
    </HostRouteBootstrapBoundary>
  );
}
