export interface DashboardEvent {
  type: "revision" | "rates" | "sync";
  revision: string | null;
  processId: string;
}
export interface Events {
  publish(event: DashboardEvent): void;
  subscribe(listener: (event: DashboardEvent) => void): () => void;
}
