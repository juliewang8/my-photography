export const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

export const bad = (message: string, status = 400) => json({ error: message }, status);

export async function body<T>(request: Request): Promise<T | null> {
  try { return (await request.json()) as T; } catch { return null; }
}
