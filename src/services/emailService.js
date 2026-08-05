const dns = require('dns');
const nodemailer = require('nodemailer');
const { promisify } = require('util');
const config = require('../config');

dns.setDefaultResultOrder('ipv4first');

const lookupIpv4 = promisify((hostname, callback) => {
  dns.lookup(hostname, { family: 4 }, callback);
});

let transporterPromise;

function isConnectionError(error) {
  const codes = ['ENETUNREACH', 'ETIMEDOUT', 'ECONNREFUSED', 'EHOSTUNREACH', 'ESOCKET'];
  return codes.some((code) => error.code === code || error.message.includes(code));
}

function buildTransportOptions(resolvedHost, hostname, port, secure, user, pass) {
  return {
    host: resolvedHost,
    port,
    secure,
    auth: { user, pass },
    tls: {
      servername: hostname,
    },
    requireTLS: !secure,
    connectionTimeout: 20000,
    greetingTimeout: 20000,
    socketTimeout: 20000,
  };
}

async function getTransporter() {
  if (!transporterPromise) {
    transporterPromise = createTransporter();
  }

  return transporterPromise;
}

async function createTransporter() {
  const { host, port, secure, user, pass } = config.smtp;

  if (!user || !pass) {
    const error = new Error('SMTP credentials are not configured');
    error.status = 500;
    throw error;
  }

  const resolvedHost = await lookupIpv4(host);
  const attempts = [
    { port, secure },
    ...(port === 587 ? [{ port: 465, secure: true }] : []),
  ];

  let lastError;

  for (const attempt of attempts) {
    const transporter = nodemailer.createTransport(
      buildTransportOptions(resolvedHost, host, attempt.port, attempt.secure, user, pass)
    );

    try {
      await transporter.verify();
      return transporter;
    } catch (error) {
      lastError = error;

      if (!isConnectionError(error)) {
        throw error;
      }
    }
  }

  throw lastError;
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildAdminWelcomeEmailHtml({ firstName, email, password, loginUrl }) {
  const safeName = escapeHtml(firstName);
  const safeEmail = escapeHtml(email);
  const safePassword = escapeHtml(password);
  const safeLoginUrl = escapeHtml(loginUrl);

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="X-UA-Compatible" content="IE=edge">
  <title>Your Instant Path admin account</title>
</head>
<body style="margin:0;padding:0;background-color:#f3f4f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#111827;-webkit-font-smoothing:antialiased;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f3f4f6;padding:40px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;">
          <tr>
            <td>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#ffffff;border-radius:24px;overflow:hidden;border:1px solid #e5e7eb;box-shadow:0 20px 45px rgba(17,24,39,0.08);">
                <tr>
                  <td style="padding:36px 36px 28px;">
                    <h1 style="margin:0 0 12px;font-size:32px;line-height:1.15;font-weight:800;color:#111827;letter-spacing:-0.03em;">
                      Welcome, ${safeName}
                    </h1>
                    <p style="margin:0;font-size:16px;line-height:1.7;color:#6b7280;">
                      Your admin access has been set up. Sign in with the credentials below to get started.
                    </p>
                  </td>
                </tr>

                <tr>
                  <td style="padding:0 36px 28px;">
                    <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                      <tr>
                        <td style="padding-bottom:12px;">
                          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f9fafb;border:1px solid #eef2f7;border-radius:18px;">
                            <tr>
                              <td style="padding:18px 20px;">
                                <div style="font-size:12px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:#9ca3af;margin-bottom:8px;">Login email</div>
                                <div style="font-size:16px;font-weight:700;color:#111827;word-break:break-all;">${safeEmail}</div>
                              </td>
                            </tr>
                          </table>
                        </td>
                      </tr>
                      <tr>
                        <td>
                          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:linear-gradient(180deg,#fff7ed 0%,#fffaf5 100%);border:1px solid #fed7aa;border-radius:18px;">
                            <tr>
                              <td style="padding:18px 20px;">
                                <div style="font-size:12px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase;color:#ea580c;margin-bottom:10px;">Temporary password</div>
                                <div style="display:inline-block;padding:12px 16px;background-color:#ffffff;border:1px solid #fdba74;border-radius:14px;font-size:18px;font-weight:800;letter-spacing:0.08em;color:#c2410c;font-family:Consolas,Monaco,'Courier New',monospace;box-shadow:inset 0 1px 0 rgba(255,255,255,0.8);">
                                  ${safePassword}
                                </div>
                              </td>
                            </tr>
                          </table>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>

                <tr>
                  <td style="padding:0 36px 32px;">
                    <table role="presentation" cellspacing="0" cellpadding="0" width="100%">
                      <tr>
                        <td align="center" style="border-radius:16px;background:linear-gradient(135deg,#ff6a00 0%,#ff8533 100%);box-shadow:0 12px 24px rgba(255,106,0,0.28);">
                          <a href="${safeLoginUrl}" style="display:block;padding:16px 24px;font-size:16px;font-weight:700;color:#ffffff;text-decoration:none;text-align:center;">
                            Open admin portal
                          </a>
                        </td>
                      </tr>
                    </table>

                    <p style="margin:18px 0 0;font-size:14px;line-height:1.6;color:#6b7280;text-align:center;">
                      Or copy this link:
                      <a href="${safeLoginUrl}" style="color:#ff6a00;text-decoration:none;font-weight:600;">${safeLoginUrl}</a>
                    </p>
                  </td>
                </tr>

                <tr>
                  <td style="padding:22px 36px;background-color:#fafafa;border-top:1px solid #f3f4f6;">
                    <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                      <tr>
                        <td style="width:28px;vertical-align:top;font-size:16px;line-height:1.4;">🔒</td>
                        <td style="padding-left:10px;">
                          <p style="margin:0 0 6px;font-size:14px;line-height:1.6;color:#374151;font-weight:600;">
                            Security reminder
                          </p>
                          <p style="margin:0;font-size:13px;line-height:1.6;color:#6b7280;">
                            Change your password after your first login. If you did not expect this invitation, contact your system administrator.
                          </p>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <tr>
            <td style="padding:24px 12px 0;text-align:center;">
              <p style="margin:0 0 6px;font-size:12px;line-height:1.6;color:#9ca3af;">
                © Instant Path · Loan Verification Division
              </p>
              <p style="margin:0;font-size:11px;line-height:1.6;color:#d1d5db;">
                This is an automated message. Please do not reply.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

async function sendAdminWelcomeEmail({ to, firstName, password }) {
  const { from, user } = config.smtp;
  const sender = from || user;
  const loginUrl = config.app.adminLoginUrl;
  const transporter = await getTransporter();

  await transporter.sendMail({
    from: `"Instant Path Admin" <${sender}>`,
    to,
    subject: 'Your Instant Path admin account',
    text: [
      `Hello ${firstName},`,
      '',
      'An admin account has been created for you on Instant Path.',
      '',
      `Email: ${to}`,
      `Temporary password: ${password}`,
      '',
      `Sign in here: ${loginUrl}`,
      '',
      'Please change your password after your first login.',
      '',
      'Instant Path',
    ].join('\n'),
    html: buildAdminWelcomeEmailHtml({
      firstName,
      email: to,
      password,
      loginUrl,
    }),
  });
}

function buildInquiryEmailHtml({ title, fields, bodyLabel, bodyText }) {
  const safeTitle = escapeHtml(title);
  const safeBodyLabel = escapeHtml(bodyLabel);
  const safeBodyText = escapeHtml(bodyText);

  const fieldRows = fields
    .map(
      ({ label, value }) => `
        <tr>
          <td style="padding:12px 0;border-bottom:1px solid #f3f4f6;">
            <div style="font-size:12px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:#9ca3af;margin-bottom:4px;">${escapeHtml(label)}</div>
            <div style="font-size:15px;line-height:1.5;color:#111827;word-break:break-word;">${escapeHtml(value)}</div>
          </td>
        </tr>`
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${safeTitle}</title>
</head>
<body style="margin:0;padding:0;background-color:#f3f4f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#111827;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f3f4f6;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background-color:#ffffff;border-radius:20px;border:1px solid #e5e7eb;overflow:hidden;">
          <tr>
            <td style="padding:28px 28px 8px;">
              <h1 style="margin:0;font-size:24px;line-height:1.3;font-weight:800;color:#111827;">${safeTitle}</h1>
            </td>
          </tr>
          <tr>
            <td style="padding:8px 28px 20px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                ${fieldRows}
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:0 28px 28px;">
              <div style="font-size:12px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:#9ca3af;margin-bottom:8px;">${safeBodyLabel}</div>
              <div style="padding:16px;background-color:#f9fafb;border:1px solid #eef2f7;border-radius:14px;font-size:15px;line-height:1.7;color:#374151;white-space:pre-wrap;">${safeBodyText}</div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function getSupportRecipient() {
  const recipient = config.app.supportEmail;

  if (!recipient) {
    const error = new Error('Support email is not configured');
    error.status = 500;
    throw error;
  }

  return recipient;
}

async function sendContactEmail({ name, email, phone, subject, message }) {
  const recipient = getSupportRecipient();
  const { from, user } = config.smtp;
  const sender = from || user;
  const transporter = await getTransporter();
  const subjectLabel = subject;

  const text = [
    'New contact form submission',
    '',
    `Name: ${name}`,
    `Email: ${email}`,
    `Phone: ${phone}`,
    `Subject: ${subjectLabel}`,
    '',
    'Message:',
    message,
  ].join('\n');

  await transporter.sendMail({
    from: `"Instant Path" <${sender}>`,
    to: recipient,
    replyTo: `"${name}" <${email}>`,
    subject: `[Contact] ${subjectLabel} — ${name}`,
    text,
    html: buildInquiryEmailHtml({
      title: 'New Contact Enquiry',
      fields: [
        { label: 'Name', value: name },
        { label: 'Email', value: email },
        { label: 'Phone', value: phone },
        { label: 'Subject', value: subjectLabel },
      ],
      bodyLabel: 'Message',
      bodyText: message,
    }),
  });
}

async function sendComplaintEmail({ name, email, phone, reference, type, description }) {
  const recipient = getSupportRecipient();
  const { from, user } = config.smtp;
  const sender = from || user;
  const transporter = await getTransporter();
  const typeLabel = type;

  const fields = [
    { label: 'Name', value: name },
    { label: 'Email', value: email },
    { label: 'Phone', value: phone },
    { label: 'Complaint Type', value: typeLabel },
  ];

  if (reference) {
    fields.push({ label: 'Account Reference', value: reference });
  }

  const text = [
    'New complaint submission',
    '',
    ...fields.map(({ label, value }) => `${label}: ${value}`),
    '',
    'Description:',
    description,
  ].join('\n');

  await transporter.sendMail({
    from: `"Instant Path" <${sender}>`,
    to: recipient,
    replyTo: `"${name}" <${email}>`,
    subject: `[Complaint] ${typeLabel} — ${name}`,
    text,
    html: buildInquiryEmailHtml({
      title: 'New Complaint',
      fields,
      bodyLabel: 'Description',
      bodyText: description,
    }),
  });
}

module.exports = {
  sendAdminWelcomeEmail,
  sendContactEmail,
  sendComplaintEmail,
};
