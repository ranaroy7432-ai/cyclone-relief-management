require('dotenv').config();
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');

async function main() {
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    multipleStatements: true, allowPublicKeyRetrieval: true
  });
  try {
    const schema = fs.readFileSync(path.join(__dirname, '..', 'sql', 'schema.sql'), 'utf8');
    await connection.query(schema);
    console.log('Cyclone Relief MySQL schema initialized successfully.');
  } finally {
    await connection.end();
  }
}
main().catch(error => { console.error('Database schema initialization failed:', error); process.exit(1); });
