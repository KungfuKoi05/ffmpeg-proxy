// Email sending, behind one small interface.
//   EMAIL_PROVIDER=smtp    Works today with no domain: a Gmail app password on the business
//                          Gmail (SMTP_HOST=smtp.gmail.com, SMTP_PORT=465).
//   EMAIL_PROVIDER=resend  Once a domain is bought and verified in Resend.
//   EMAIL_PROVIDER=log     Default. Nothing is sent; the email is written to the function log
//                          and the order records provider "log" so it is obvious no email went out.
import nodemailer from 'nodemailer';
import type { Env } from './env';
import type { Logger } from './http';

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
  replyTo?: string;
}

export interface EmailSender {
  provider: Env['EMAIL_PROVIDER'];
  send(msg: EmailMessage): Promise<void>;
}

export function createEmailSender(env: Env, log: Logger, fetchImpl: typeof fetch = fetch): EmailSender {
  const from = env.EMAIL_FROM ?? env.CONTACT_EMAIL;

  if (env.EMAIL_PROVIDER === 'resend' && env.RESEND_API_KEY) {
    return {
      provider: 'resend',
      async send(msg) {
        // UNVERIFIED against resend.com docs (not reachable from the build environment).
        const res = await fetchImpl('https://api.resend.com/emails', {
          method: 'POST',
          headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ from, to: [msg.to], subject: msg.subject, html: msg.html, text: msg.text, reply_to: msg.replyTo }),
          signal: AbortSignal.timeout(8000),
        });
        if (!res.ok) throw new Error(`Resend ${res.status}: ${(await res.text()).slice(0, 200)}`);
      },
    };
  }

  if (env.EMAIL_PROVIDER === 'smtp' && env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS) {
    const port = Number(env.SMTP_PORT ?? 465);
    const transport = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port,
      secure: port === 465,
      auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
      connectionTimeout: 8000,
    });
    return {
      provider: 'smtp',
      async send(msg) {
        await transport.sendMail({ from, to: msg.to, subject: msg.subject, text: msg.text, html: msg.html, replyTo: msg.replyTo });
      },
    };
  }

  if (env.EMAIL_PROVIDER !== 'log') log.warn(`[email] EMAIL_PROVIDER=${env.EMAIL_PROVIDER} but its settings are incomplete — logging instead of sending.`);
  return {
    provider: 'log',
    async send(msg) {
      log.info(`[email:log-only] to=${msg.to} subject="${msg.subject}"\n${msg.text}`);
    },
  };
}
