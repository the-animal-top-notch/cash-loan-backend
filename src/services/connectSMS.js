require("dotenv").config();
const fs = require("fs");
const path = require("path");
const https = require("https");
const tls = require("tls");
const fetch = require("node-fetch");

const smsIntermediateCa = fs.readFileSync(
  path.join(__dirname, "../../certs/connectsms-intermediate.pem")
);

// ConnectSMS may not send the full certificate chain; include the Thawte
// intermediate so Linux servers with older CA bundles can verify the leaf cert.
const smsHttpsAgent = new https.Agent({
  ca: [...tls.rootCertificates, smsIntermediateCa],
});

const SMS_TIMEOUT_MS = 15000;

function smsUnavailableError() {
  const error = new Error(
    "We could not send your SMS right now. Please try again in a few minutes."
  );
  error.status = 503;
  // Safe to show to customers in production (see errorHandler).
  error.isPublic = true;
  return error;
}

async function callExternalApi(destination, message) {
  let response;
  let text;

  try {
    const url = new URL(process.env.SMS_API_URL);
    url.searchParams.append("from_number", process.env.SMS_API_SENDERID);
    url.searchParams.append("username", process.env.SMS_API_USERNAME);
    url.searchParams.append("password", process.env.SMS_API_PASSWORD);
    url.searchParams.append("destination", destination);
    url.searchParams.append("message", message);

    response = await fetch(url, { agent: smsHttpsAgent, timeout: SMS_TIMEOUT_MS });
    text = (await response.text()).trim();
  } catch (error) {
    // Never log error.message: it contains the request URL, which includes the
    // SMS password and the customer's OTP.
    console.error("SMS API unreachable:", error.code || error.type || error.name);
    throw smsUnavailableError();
  }

  // ConnectSMS returns "0,Send successful" when the message is accepted.
  if (!response.ok || text.split(",")[0].trim() !== "0") {
    console.error("SMS API rejected message:", response.status, text.slice(0, 200));
    throw smsUnavailableError();
  }

  console.log("SMS API response:", text);
  return text;
}

module.exports = callExternalApi;
