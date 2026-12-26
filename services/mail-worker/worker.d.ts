declare const worker: { email(message: { to: string; from: string; rawSize: number; raw: ReadableStream; setReject(reason: string): void }, env: { INBOUND_URL: string; MAIL_INBOUND_SECRET: string }): Promise<void> };
export default worker;
