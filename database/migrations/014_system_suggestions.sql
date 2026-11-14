CREATE TABLE IF NOT EXISTS system_suggestions (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id INT UNSIGNED NOT NULL,
  suggestion TEXT NOT NULL,
  status ENUM('pending', 'reviewed', 'implemented') NOT NULL DEFAULT 'pending',
  admin_comment TEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_suggestions_user (user_id),
  INDEX idx_suggestions_status (status)
);
