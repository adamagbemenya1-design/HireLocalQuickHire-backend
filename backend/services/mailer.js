// ========================================
//  EMAIL
// ========================================
// One place that sends mail: a password reset, a new application, an offer.
//
// It talks SMTP, so any provider works (Gmail app password, Brevo, Resend
// SMTP, Mailgun). Set:
//   SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM
//
// Until SMTP_HOST is set every send is skipped and logged. The API keeps
// working, and no request fails because mail is not configured yet.

let nodemailer = null;
let transport = null;

const isConfigured = () =>
    Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);

const appUrl = () => {
    const value =
        process.env.APP_URL ||
        (process.env.FRONTEND_ORIGIN || '').split(',')[0] ||
        'http://localhost:5173';
    return value.trim().replace(/\/$/, '');
};

const getTransport = () => {
    if (transport) return transport;
    if (!isConfigured()) return null;

    if (!nodemailer) nodemailer = require('nodemailer');

    const port = Number(process.env.SMTP_PORT) || 587;

    transport = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port,
        secure: port === 465,
        auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    });

    return transport;
};

const escapeHtml = (text = '') =>
    String(text)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');

// Send one message. Never throws: the caller's request must not fail
// because the mail provider is down.
const sendMail = async ({ to, subject, text, html }) => {
    const mailer = getTransport();

    if (!mailer || !to) {
        console.log(`[mail] skipped "${subject}" (SMTP is not configured or no address)`);
        return false;
    }

    try {
        await mailer.sendMail({
            from: process.env.MAIL_FROM || process.env.SMTP_USER,
            to,
            subject,
            text,
            html,
        });
        return true;
    } catch (error) {
        console.error('[mail] could not send:', error.message);
        return false;
    }
};

// A small, readable wrapper so every message looks like the product.
const layout = (title, bodyHtml) => `
<div style="font-family:system-ui,-apple-system,'Segoe UI',sans-serif;background:#f4f1ec;padding:28px">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:18px;padding:28px">
    <p style="margin:0 0 18px;font-size:15px;font-weight:700;color:#2c2018">
      HireLocal <span style="color:#e2703a">QuickHire</span>
    </p>
    <h1 style="margin:0 0 12px;font-size:20px;color:#2c2018">${escapeHtml(title)}</h1>
    ${bodyHtml}
    <p style="margin:24px 0 0;font-size:12px;color:#8a7c70">
      You get this email because you use HireLocal QuickHire.
    </p>
  </div>
</div>`;

const button = (href, label) => `
<p style="margin:18px 0">
  <a href="${href}" style="display:inline-block;background:#e2703a;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 18px;border-radius:12px">${escapeHtml(
      label
  )}</a>
</p>
<p style="margin:0;font-size:12px;color:#8a7c70;word-break:break-all">${href}</p>`;

// A new account hears that it is ready.
const sendWelcomeEmail = ({ to, name, role }) => {
    const link = `${appUrl()}${role === 'employer' ? '/dashboard' : '/find-work'}`;
    const nextStep =
        role === 'employer'
            ? 'Post your first job and find local workers.'
            : 'Find local work and complete your profile.';

    return sendMail({
        to,
        subject: 'Welcome to HireLocal QuickHire',
        text: `Hello ${name || 'there'},\n\nWelcome to HireLocal QuickHire. Your account is ready.\n\n${nextStep}\n\nOpen the app:\n${link}\n`,
        html: layout(
            'Welcome to HireLocal QuickHire',
            `<p style="font-size:14px;color:#4a3d33;line-height:1.6">Hello ${
                name ? escapeHtml(name) : 'there'
            }, your account is ready.</p>
             <p style="font-size:14px;color:#4a3d33;line-height:1.6">${escapeHtml(nextStep)}</p>
             ${button(link, 'Open HireLocal')}`
        ),
    });
};

// The link a person clicks when they forgot their password.
const sendPasswordResetEmail = ({ to, name, link }) =>
    sendMail({
        to,
        subject: 'Reset your HireLocal password',
        text: `Hello ${name || 'there'},\n\nUse this link to set a new password. It works once and expires in one hour:\n${link}\n\nIf you did not ask for this, ignore this email.\n`,
        html: layout(
            'Set a new password',
            `<p style="font-size:14px;color:#4a3d33;line-height:1.6">Hello ${
                name ? escapeHtml(name) : 'there'
            }, use the button below to choose a new password. The link works once and expires in one hour.</p>
             ${button(link, 'Set a new password')}
             <p style="font-size:12px;color:#8a7c70">If you did not ask for this, ignore this email. Your password stays the same.</p>`
        ),
    });

// A business hears about every new applicant.
const sendNewApplicationEmail = ({ to, business, jobTitle, applicant, link }) =>
    sendMail({
        to,
        subject: `New application: ${jobTitle}`,
        text: `${applicant} applied for "${jobTitle}".\n\nOpen your dashboard to read it:\n${link}\n`,
        html: layout(
            'You have a new applicant',
            `<p style="font-size:14px;color:#4a3d33;line-height:1.6">
               <strong>${escapeHtml(applicant)}</strong> applied for
               <strong>${escapeHtml(jobTitle)}</strong> at ${escapeHtml(business || 'your business')}.
             </p>
             ${button(link, 'Read the application')}`
        ),
    });

// A worker hears that an offer is waiting.
const sendOfferEmail = ({ to, name, business, jobTitle, pay, startDate, note, link }) =>
    sendMail({
        to,
        subject: `An offer from ${business}: ${jobTitle}`,
        text: `Hello ${name || 'there'},\n\n${business} sent you an offer for "${jobTitle}".\nPay: ${
            pay || 'see the offer'
        }\nStart: ${startDate || 'see the offer'}\n${note ? `Note: ${note}\n` : ''}\nAnswer it here:\n${link}\n`,
        html: layout(
            'You have a job offer',
            `<p style="font-size:14px;color:#4a3d33;line-height:1.6">
               <strong>${escapeHtml(business)}</strong> sent you an offer for
               <strong>${escapeHtml(jobTitle)}</strong>.
             </p>
             <p style="font-size:14px;color:#4a3d33;line-height:1.8">
               Pay: <strong>${escapeHtml(pay || 'see the offer')}</strong><br />
               Starts: <strong>${escapeHtml(startDate || 'see the offer')}</strong>
               ${note ? `<br />Note: ${escapeHtml(note)}` : ''}
             </p>
             ${button(link, 'Answer the offer')}`
        ),
    });

module.exports = {
    isConfigured,
    appUrl,
    sendMail,
    sendWelcomeEmail,
    sendPasswordResetEmail,
    sendNewApplicationEmail,
    sendOfferEmail,
};
