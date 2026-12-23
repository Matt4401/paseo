import { useLocalSearchParams } from "expo-router";
import { HostRouteBootstrapBoundary } from "@/components/host-route-bootstrap-boundary";
import { TicketSkillsScreen } from "@/screens/ticket-library-screens";

export default function TicketSkillsRoute() {
  const { serverId } = useLocalSearchParams<{ serverId: string }>();
  return (
    <HostRouteBootstrapBoundary>
      <TicketSkillsScreen serverId={serverId} />
    </HostRouteBootstrapBoundary>
  );
}
