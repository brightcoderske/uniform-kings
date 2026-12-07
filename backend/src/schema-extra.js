// Tables and columns added for the features described in the Uniform Kings website
// specification: wishlists, reviews, coupons, returns, quotations, newsletters,
// child profiles, delivery zones, pickup points and uniform packages.
// Every statement here is safe to run repeatedly.
export const NEW_TABLES = [
  `CREATE TABLE IF NOT EXISTS wishlists (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT UNSIGNED NOT NULL,
    product_id BIGINT UNSIGNED NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_wishlist_user FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_wishlist_product FOREIGN KEY(product_id) REFERENCES products(id) ON DELETE CASCADE,
    UNIQUE KEY uq_wishlist(user_id,product_id)
  ) ENGINE=InnoDB`,

  `CREATE TABLE IF NOT EXISTS product_reviews (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    product_id BIGINT UNSIGNED NOT NULL,
    user_id BIGINT UNSIGNED NULL,
    order_id BIGINT UNSIGNED NULL,
    customer_name VARCHAR(120) NOT NULL,
    rating TINYINT UNSIGNED NOT NULL,
    title VARCHAR(160) NULL,
    body TEXT NULL,
    is_verified BOOLEAN NOT NULL DEFAULT FALSE,
    status ENUM('pending','published','rejected') NOT NULL DEFAULT 'pending',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_review_product FOREIGN KEY(product_id) REFERENCES products(id) ON DELETE CASCADE,
    CONSTRAINT fk_review_user FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE SET NULL,
    INDEX idx_review_product(product_id,status)
  ) ENGINE=InnoDB`,

  `CREATE TABLE IF NOT EXISTS coupons (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    code VARCHAR(40) NOT NULL UNIQUE,
    description VARCHAR(190) NULL,
    discount_type ENUM('percent','fixed','free_delivery') NOT NULL DEFAULT 'percent',
    value DECIMAL(12,2) NOT NULL DEFAULT 0,
    min_subtotal DECIMAL(12,2) NOT NULL DEFAULT 0,
    min_quantity INT UNSIGNED NOT NULL DEFAULT 0,
    category_id BIGINT UNSIGNED NULL,
    school_id BIGINT UNSIGNED NULL,
    starts_at DATETIME NULL,
    ends_at DATETIME NULL,
    usage_limit INT UNSIGNED NULL,
    used_count INT UNSIGNED NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_coupon_category FOREIGN KEY(category_id) REFERENCES categories(id) ON DELETE SET NULL,
    CONSTRAINT fk_coupon_school FOREIGN KEY(school_id) REFERENCES schools(id) ON DELETE SET NULL
  ) ENGINE=InnoDB`,

  `CREATE TABLE IF NOT EXISTS newsletter_subscribers (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    email VARCHAR(190) NOT NULL UNIQUE,
    name VARCHAR(120) NULL,
    source VARCHAR(60) NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  ) ENGINE=InnoDB`,

  `CREATE TABLE IF NOT EXISTS quote_requests (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    reference VARCHAR(32) NOT NULL UNIQUE,
    organisation VARCHAR(190) NOT NULL,
    organisation_type VARCHAR(80) NULL,
    contact_person VARCHAR(160) NOT NULL,
    phone VARCHAR(40) NOT NULL,
    email VARCHAR(190) NOT NULL,
    uniform_type VARCHAR(190) NULL,
    quantity INT UNSIGNED NULL,
    branding TEXT NULL,
    preferred_colours VARCHAR(190) NULL,
    delivery_date DATE NULL,
    instructions TEXT NULL,
    attachment_path VARCHAR(500) NULL,
    status ENUM('new','contacted','quoted','won','closed') NOT NULL DEFAULT 'new',
    admin_notes TEXT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_quote_status(status,created_at)
  ) ENGINE=InnoDB`,

  `CREATE TABLE IF NOT EXISTS return_requests (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    reference VARCHAR(32) NOT NULL UNIQUE,
    order_id BIGINT UNSIGNED NOT NULL,
    order_item_id BIGINT UNSIGNED NULL,
    user_id BIGINT UNSIGNED NULL,
    request_type ENUM('exchange','return') NOT NULL DEFAULT 'exchange',
    reason VARCHAR(190) NOT NULL,
    preferred_size VARCHAR(80) NULL,
    item_condition VARCHAR(120) NULL,
    details TEXT NULL,
    image_path VARCHAR(500) NULL,
    status ENUM('requested','approved','rejected','received','completed') NOT NULL DEFAULT 'requested',
    admin_notes TEXT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_return_order FOREIGN KEY(order_id) REFERENCES orders(id) ON DELETE CASCADE,
    CONSTRAINT fk_return_item FOREIGN KEY(order_item_id) REFERENCES order_items(id) ON DELETE SET NULL,
    CONSTRAINT fk_return_user FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE SET NULL,
    INDEX idx_return_status(status,created_at)
  ) ENGINE=InnoDB`,

  `CREATE TABLE IF NOT EXISTS child_profiles (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    user_id BIGINT UNSIGNED NOT NULL,
    name VARCHAR(120) NOT NULL,
    school_id BIGINT UNSIGNED NULL,
    grade VARCHAR(60) NULL,
    gender VARCHAR(30) NULL,
    clothing_size VARCHAR(60) NULL,
    shoe_size VARCHAR(30) NULL,
    notes VARCHAR(255) NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_child_user FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_child_school FOREIGN KEY(school_id) REFERENCES schools(id) ON DELETE SET NULL
  ) ENGINE=InnoDB`,

  `CREATE TABLE IF NOT EXISTS delivery_zones (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    county VARCHAR(80) NULL,
    towns VARCHAR(500) NULL,
    fee DECIMAL(12,2) NOT NULL DEFAULT 0,
    free_over DECIMAL(12,2) NULL,
    lead_time VARCHAR(120) NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    sort_order INT NOT NULL DEFAULT 0
  ) ENGINE=InnoDB`,

  `CREATE TABLE IF NOT EXISTS pickup_locations (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    address VARCHAR(255) NULL,
    county VARCHAR(80) NULL,
    phone VARCHAR(40) NULL,
    opening_hours VARCHAR(190) NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    sort_order INT NOT NULL DEFAULT 0
  ) ENGINE=InnoDB`,

  `CREATE TABLE IF NOT EXISTS uniform_packages (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(190) NOT NULL,
    slug VARCHAR(210) NOT NULL UNIQUE,
    school_id BIGINT UNSIGNED NULL,
    description TEXT NULL,
    image_path VARCHAR(500) NULL,
    discount_percent DECIMAL(5,2) NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_package_school FOREIGN KEY(school_id) REFERENCES schools(id) ON DELETE SET NULL
  ) ENGINE=InnoDB`,

  `CREATE TABLE IF NOT EXISTS uniform_package_items (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    package_id BIGINT UNSIGNED NOT NULL,
    product_id BIGINT UNSIGNED NOT NULL,
    quantity INT UNSIGNED NOT NULL DEFAULT 1,
    sort_order INT NOT NULL DEFAULT 0,
    CONSTRAINT fk_packitem_package FOREIGN KEY(package_id) REFERENCES uniform_packages(id) ON DELETE CASCADE,
    CONSTRAINT fk_packitem_product FOREIGN KEY(product_id) REFERENCES products(id) ON DELETE CASCADE
  ) ENGINE=InnoDB`,

  `CREATE TABLE IF NOT EXISTS login_attempts (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    email VARCHAR(190) NOT NULL,
    ip_address VARCHAR(64) NULL,
    succeeded BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_attempt_email(email,created_at)
  ) ENGINE=InnoDB`,

  `CREATE TABLE IF NOT EXISTS stock_movements (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    variant_id BIGINT UNSIGNED NULL,
    product_id BIGINT UNSIGNED NULL,
    change_qty INT NOT NULL,
    reason ENUM('order','restock','damaged','returned','correction') NOT NULL DEFAULT 'correction',
    reference VARCHAR(60) NULL,
    user_id BIGINT UNSIGNED NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_movement_variant FOREIGN KEY(variant_id) REFERENCES product_variants(id) ON DELETE SET NULL,
    CONSTRAINT fk_movement_product FOREIGN KEY(product_id) REFERENCES products(id) ON DELETE SET NULL,
    CONSTRAINT fk_movement_user FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE SET NULL,
    INDEX idx_movement_date(created_at)
  ) ENGINE=InnoDB`,

  `CREATE TABLE IF NOT EXISTS restock_alerts (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    variant_id BIGINT UNSIGNED NOT NULL,
    email VARCHAR(190) NOT NULL,
    notified_at DATETIME NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_alert_variant FOREIGN KEY(variant_id) REFERENCES product_variants(id) ON DELETE CASCADE,
    UNIQUE KEY uq_alert(variant_id,email)
  ) ENGINE=InnoDB`,

  `CREATE TABLE IF NOT EXISTS contact_messages (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    email VARCHAR(190) NOT NULL,
    phone VARCHAR(40) NULL,
    subject VARCHAR(190) NULL,
    message TEXT NOT NULL,
    status ENUM('new','answered','closed') NOT NULL DEFAULT 'new',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_contact_status(status,created_at)
  ) ENGINE=InnoDB`,
];

// [table, column, definition] — added only when the column is missing.
export const NEW_COLUMNS = [
  ["orders", "discount", "DECIMAL(12,2) NOT NULL DEFAULT 0 AFTER subtotal"],
  ["orders", "coupon_code", "VARCHAR(40) NULL AFTER discount"],
  ["orders", "personalisation_total", "DECIMAL(12,2) NOT NULL DEFAULT 0 AFTER coupon_code"],
  ["orders", "county", "VARCHAR(80) NULL AFTER delivery_address"],
  ["orders", "town", "VARCHAR(120) NULL AFTER county"],
  ["orders", "pickup_location", "VARCHAR(160) NULL AFTER town"],
  ["orders", "delivery_agent", "VARCHAR(120) NULL AFTER pickup_location"],
  ["orders", "school_name", "VARCHAR(160) NULL AFTER customer_name"],
  ["orders", "tracking_note", "TEXT NULL AFTER notes"],
  ["order_items", "personalisation", "VARCHAR(255) NULL AFTER colour"],
  ["order_items", "personalisation_fee", "DECIMAL(12,2) NOT NULL DEFAULT 0 AFTER personalisation"],
  ["products", "allow_personalisation", "BOOLEAN NOT NULL DEFAULT FALSE"],
  ["products", "personalisation_fee", "DECIMAL(12,2) NOT NULL DEFAULT 0"],
  ["products", "personalisation_options", "VARCHAR(500) NULL"],
  ["products", "size_guide", "TEXT NULL"],
  ["products", "rating_average", "DECIMAL(3,2) NOT NULL DEFAULT 0"],
  ["products", "rating_count", "INT UNSIGNED NOT NULL DEFAULT 0"],
  ["schools", "uniform_requirements", "TEXT NULL"],
  ["schools", "announcement", "VARCHAR(500) NULL"],
  ["schools", "contact_person", "VARCHAR(160) NULL"],
  ["schools", "contact_phone", "VARCHAR(40) NULL"],
  ["users", "phone", "VARCHAR(40) NULL AFTER email"],
  ["users", "notes", "TEXT NULL"],
];
