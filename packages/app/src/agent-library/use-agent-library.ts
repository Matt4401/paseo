import { useCallback, useMemo } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import type { AgentLibrarySnapshot } from "@getpaseo/protocol/agent-library";
import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import { useFetchQuery } from "@/data/query";
import { useHostFeature } from "@/runtime/host-features";
import { useHostRuntimeClient, useHostRuntimeIsConnected } from "@/runtime/host-runtime";

type LibraryChange = (client: DaemonClient) => Promise<AgentLibrarySnapshot>;

/** Every change answers with the whole library, which replaces the cached one. */
export function useAgentLibrary(serverId: string) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const client = useHostRuntimeClient(serverId);
  const connected = useHostRuntimeIsConnected(serverId);
  const supported = useHostFeature(serverId, "agentLibrary");
  const queryKey = useMemo(() => ["host", serverId, "agent-library"] as const, [serverId]);
  const query = useFetchQuery<AgentLibrarySnapshot, Error>({
    queryKey,
    queryFn: () => {
      if (!client) throw new Error(t("agentLibrary.unavailable"));
      return client.getAgentLibrary();
    },
    enabled: supported && client !== null && connected,
    retry: false,
    dataShape: "value",
    staleTimeMs: 0,
  });
  const mutation = useMutation<AgentLibrarySnapshot, Error, LibraryChange>({
    mutationFn: async (change) => {
      if (!client) throw new Error(t("agentLibrary.unavailable"));
      return change(client);
    },
    onSuccess: (library) => queryClient.setQueryData(queryKey, library),
  });
  const { mutateAsync } = mutation;
  /** Rejects with the host's reason, for the caller to show beside the action. */
  const change = useCallback((run: LibraryChange) => mutateAsync(run), [mutateAsync]);
  return {
    client,
    connected,
    supported,
    library: query.data ?? null,
    error: query.error,
    isChanging: mutation.isPending,
    change,
  };
}

export type AgentLibraryController = ReturnType<typeof useAgentLibrary>;
