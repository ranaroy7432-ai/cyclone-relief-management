CREATE DATABASE IF NOT EXISTS cyclone_relief CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE cyclone_relief;

CREATE TABLE IF NOT EXISTS users (
  user_id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(190) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('admin','staff','volunteer') NOT NULL DEFAULT 'staff',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS camps (
  camp_id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  location VARCHAR(255) NOT NULL,
  capacity INT NOT NULL DEFAULT 0,
  contact VARCHAR(40),
  status ENUM('Active','Inactive') NOT NULL DEFAULT 'Active',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS families (
  family_id INT AUTO_INCREMENT PRIMARY KEY,
  head_name VARCHAR(150) NOT NULL,
  phone VARCHAR(40),
  address TEXT,
  camp_id INT NOT NULL,
  members_count INT NOT NULL DEFAULT 1,
  beds_allocated INT NOT NULL DEFAULT 0,
  priority ENUM('Normal','Child','Elderly','Patient','Urgent') NOT NULL DEFAULT 'Normal',
  registered_by INT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_family_camp FOREIGN KEY (camp_id) REFERENCES camps(camp_id),
  CONSTRAINT fk_family_user FOREIGN KEY (registered_by) REFERENCES users(user_id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS persons (
  person_id INT AUTO_INCREMENT PRIMARY KEY,
  family_id INT NOT NULL,
  full_name VARCHAR(150) NOT NULL,
  age INT,
  gender ENUM('Male','Female','Other','Prefer not to say') DEFAULT 'Prefer not to say',
  health_note TEXT,
  priority ENUM('Normal','Child','Elderly','Patient','Urgent') NOT NULL DEFAULT 'Normal',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_person_family FOREIGN KEY (family_id) REFERENCES families(family_id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS inventory (
  item_id INT AUTO_INCREMENT PRIMARY KEY,
  item VARCHAR(150) NOT NULL,
  category VARCHAR(80) NOT NULL DEFAULT 'General',
  quantity INT NOT NULL DEFAULT 0,
  unit VARCHAR(30) NOT NULL DEFAULT 'units',
  low_stock_threshold INT NOT NULL DEFAULT 10,
  camp_id INT NOT NULL,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_inventory_camp FOREIGN KEY (camp_id) REFERENCES camps(camp_id),
  UNIQUE KEY uq_item_camp (item, camp_id)
);
CREATE TABLE IF NOT EXISTS distributions (
  dist_id INT AUTO_INCREMENT PRIMARY KEY,
  family_id INT NOT NULL,
  item_id INT NOT NULL,
  quantity INT NOT NULL,
  notes TEXT,
  issued_by INT,
  distributed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_dist_family FOREIGN KEY (family_id) REFERENCES families(family_id),
  CONSTRAINT fk_dist_item FOREIGN KEY (item_id) REFERENCES inventory(item_id),
  CONSTRAINT fk_dist_user FOREIGN KEY (issued_by) REFERENCES users(user_id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS health_records (
  health_id INT AUTO_INCREMENT PRIMARY KEY,
  person_id INT NOT NULL,
  condition_note TEXT NOT NULL,
  treatment TEXT,
  checkup_date DATE NOT NULL,
  recorded_by INT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_health_person FOREIGN KEY (person_id) REFERENCES persons(person_id) ON DELETE CASCADE,
  CONSTRAINT fk_health_user FOREIGN KEY (recorded_by) REFERENCES users(user_id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS volunteers (
  vol_id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NULL,
  full_name VARCHAR(150) NOT NULL,
  phone VARCHAR(40),
  role VARCHAR(100) NOT NULL,
  shift VARCHAR(100) NOT NULL,
  camp_id INT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_vol_user FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE SET NULL,
  CONSTRAINT fk_vol_camp FOREIGN KEY (camp_id) REFERENCES camps(camp_id)
);
CREATE TABLE IF NOT EXISTS volunteer_attendance (
  attendance_id INT AUTO_INCREMENT PRIMARY KEY,
  vol_id INT NOT NULL,
  attendance_date DATE NOT NULL,
  status ENUM('Present','Absent','On Leave') NOT NULL DEFAULT 'Present',
  marked_by INT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_att_vol FOREIGN KEY (vol_id) REFERENCES volunteers(vol_id) ON DELETE CASCADE,
  CONSTRAINT fk_att_user FOREIGN KEY (marked_by) REFERENCES users(user_id) ON DELETE SET NULL,
  UNIQUE KEY uq_vol_date (vol_id, attendance_date)
);
CREATE TABLE IF NOT EXISTS activity_log (
  log_id BIGINT AUTO_INCREMENT PRIMARY KEY,
  user_id INT,
  action VARCHAR(120) NOT NULL,
  details TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_log_user FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE SET NULL
);
