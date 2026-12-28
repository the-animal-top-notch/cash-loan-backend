const authService = require('../services/authService');
const otpService = require('../services/otpService');

async function sendOtp(req, res) {
  const { phone, purpose } = req.body;

  // Tell existing customers before sending an SMS, not after the whole form.
  if (purpose === 'registration') {
    await authService.assertPhoneNotRegistered(phone);
  }

  const result = await otpService.sendOtp(phone, purpose);

  res.status(200).json({
    success: true,
    message: 'OTP sent successfully',
    data: result,
  });
}

async function verifyOtp(req, res) {
  const { phone, otp, purpose } = req.body;
  const result = await otpService.verifyOtp(phone, otp, purpose);

  res.status(200).json({
    success: true,
    message: 'OTP verified successfully',
    data: result,
  });
}

async function register(req, res) {
  const result = await authService.register(req.body);

  res.status(201).json({
    success: true,
    message: 'Registration successful',
    data: result,
  });
}

async function login(req, res) {
  const result = await authService.login(req.body);

  res.status(200).json({
    success: true,
    message: 'Login successful',
    data: result,
  });
}

async function adminLogin(req, res) {
  const result = await authService.adminLogin(req.body);

  res.status(200).json({
    success: true,
    message: 'Admin login successful',
    data: result,
  });
}

async function adminForgotPassword(req, res) {
  const { email } = req.body;
  const result = await authService.adminForgotPassword(email);

  res.status(200).json({
    success: true,
    message: result.message,
    data: result,
  });
}

async function adminVerifyResetOtp(req, res) {
  const { email, otp } = req.body;
  const result = await authService.adminVerifyResetOtp(email, otp);

  res.status(200).json({
    success: true,
    message: 'OTP verified successfully',
    data: result,
  });
}

async function adminResetPassword(req, res) {
  const result = await authService.adminResetPassword(req.body);

  res.status(200).json({
    success: true,
    message: result.message,
  });
}

async function forgotPassword(req, res) {
  const { phone } = req.body;
  const result = await authService.forgotPassword(phone);

  res.status(200).json({
    success: true,
    message: result.message,
    data: result,
  });
}

async function resetPassword(req, res) {
  const result = await authService.resetPassword(req.body);

  res.status(200).json({
    success: true,
    message: result.message,
  });
}

async function refresh(req, res) {
  const result = await authService.refreshSession(req.body.refreshToken);

  res.status(200).json({
    success: true,
    message: 'Session refreshed',
    data: result,
  });
}

async function logout(req, res) {
  const result = await authService.logout(req.body.refreshToken);

  res.status(200).json({
    success: true,
    message: result.message,
  });
}

module.exports = {
  sendOtp,
  verifyOtp,
  register,
  login,
  adminLogin,
  refresh,
  logout,
  adminForgotPassword,
  adminVerifyResetOtp,
  adminResetPassword,
  forgotPassword,
  resetPassword,
};
