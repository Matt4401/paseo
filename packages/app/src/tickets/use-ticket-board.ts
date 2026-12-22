import { useCallback, useEffect, useMemo } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import type {
  DaemonClient,
  TicketBoard,
  TicketThread,
} from "@getpaseo/client/internal/daemon-client";
import { useFetchQuery } from "@/data/query";
import { useHostFeatureAvailability } from "@/runtime/host-features";
import { useHostRuntimeClient, useHostRuntimeIsConnected } from "@/runtime/host-runtime";

function ticketsQueryKey(serverId: string) {
  return ["host", serverId, "tickets"] as const;
}

/** A host's tickets, read again whenever the host reports a change. */
export function useTicketBoard(serverId: string) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const client = useHostRuntimeClient(serverId);
  const connected = useHostRuntimeIsConnected(serverId);
  /** Null until the host has said what it supports. */
  const supported = useHostFeatureAvailability(serverId, "tickets");
  const queryKey = useMemo(() => ticketsQueryKey(serverId), [serverId]);
  const query = useFetchQuery<TicketBoard, Error>({
    queryKey: [...queryKey, "board"],
    queryFn: () => {
      if (!client) throw new Error(t("tickets.disconnected"));
      return client.listTickets();
    },
    enabled: supported === true && client !== null && connected,
    dataShape: "value",
    staleTimeMs: 0,
  });

  useEffect(() => {
    if (!client || !connected || supported !== true) return undefined;
    const observation = client.observeTickets();
    const refresh = () => void queryClient.invalidateQueries({ queryKey });
    // A change between the first read and the subscription would otherwise be missed.
    const unsubscribe = observation.subscribe({ snapshot: refresh, update: refresh });
    return () => {
      unsubscribe();
      void observation.release().catch(() => undefined);
    };
  }, [client, connected, queryClient, queryKey, supported]);

  const mutation = useMutation<unknown, Error, (client: DaemonClient) => Promise<unknown>>({
    mutationFn: async (run) => {
      if (!client) throw new Error(t("tickets.disconnected"));
      return run(client);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey }),
  });
  const { mutateAsync } = mutation;
  /** Rejects with the host's reason, for the caller to show. */
  const change = useCallback(
    (run: (client: DaemonClient) => Promise<unknown>) => mutateAsync(run),
    [mutateAsync],
  );
  const { refetch } = query;
  const retry = useCallback(() => void refetch(), [refetch]);

  return {
    connected,
    supported,
    board: query.data ?? null,
    error: query.error,
    isChanging: mutation.isPending,
    change,
    retry,
  };
}

export type TicketBoardController = ReturnType<typeof useTicketBoard>;

export function useTicketThread(serverId: string, ticketId: number) {
  const client = useHostRuntimeClient(serverId);
  const { t } = useTranslation();
  return useFetchQuery<TicketThread, Error>({
    queryKey: [...ticketsQueryKey(serverId), "thread", ticketId],
    queryFn: () => {
      if (!client) throw new Error(t("tickets.disconnected"));
      return client.getTicket(ticketId);
    },
    enabled: client !== null,
    dataShape: "value",
    staleTimeMs: 0,
  });
}
