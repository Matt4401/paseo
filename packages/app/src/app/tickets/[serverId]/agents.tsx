import { useLocalSearchParams } from "expo-router";
import { HostRouteBootstrapBoundary } from "@/components/host-route-bootstrap-boundary";
import { TicketAgentsScreen } from "@/screens/ticket-library-screens";

export default function TicketAgentsRoute() {
  const { serverId } = useLocalSearchParams<{ serverId: string }>();
  return (
    <HostRouteBootstrapBoundary>
      <TicketAgentsScreen serverId={serverId} />
    </HostRouteBootstrapBoundary>
  );
}
