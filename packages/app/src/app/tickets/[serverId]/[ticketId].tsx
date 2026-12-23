import { useLocalSearchParams } from "expo-router";
import { HostRouteBootstrapBoundary } from "@/components/host-route-bootstrap-boundary";
import { TicketScreen } from "@/screens/ticket-screen";

export default function TicketRoute() {
  const { serverId, ticketId } = useLocalSearchParams<{ serverId: string; ticketId: string }>();
  return (
    <HostRouteBootstrapBoundary>
      <TicketScreen
        key={`${serverId}:${ticketId}`}
        serverId={serverId}
        ticketId={Number(ticketId)}
      />
    </HostRouteBootstrapBoundary>
  );
}
