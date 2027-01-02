import { z } from "zod";
import { requireIdentity } from "src/server/auth/identity";
import { getPlayerService } from "src/server/db/provider";
import { endpoint, requireOrigin } from "src/server/http/response";
export const runtime = "nodejs";
export async function GET() {
  return endpoint(async () => (await getPlayerService()).leaderboard());
}
export async function POST(request: Request) {
  return endpoint(async () => {
    requireOrigin(request);
    const identity = await requireIdentity(request.headers);
    const { name } = z.object({ name: z.string().trim().min(1).max(60) }).strict().parse(await request.json());
    return (await getPlayerService()).resolve(identity, name);
  });
}
