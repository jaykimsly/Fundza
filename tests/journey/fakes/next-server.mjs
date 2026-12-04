// Minimal next/server for calling route handlers directly: NextResponse.json and after().
export class NextResponse {
  constructor(body, init = {}) { this.body = body; this.status = init.status ?? 200; this.headers = init.headers ?? {}; }
  static json(body, init = {}) { return new NextResponse(body, init); }
  async json() { return this.body; }
  get ok() { return this.status >= 200 && this.status < 300; }
}
export class NextRequest {
  constructor(body) { this.payload = body; }
  async json() { return this.payload; }
}
export function after() {}
