export interface PlatformPublisher {
  publish(content: Record<string, unknown>, account: Record<string, unknown>): Promise<Record<string, unknown>>;
  validateContent(content: Record<string, unknown>): Promise<{ valid: boolean; errors: string[] }>;
  getPreview(content: Record<string, unknown>, account?: Record<string, unknown>): Promise<Record<string, unknown>>;
}
