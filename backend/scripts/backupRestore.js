const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const mongoose = require('mongoose');

function getEjson() {
  return (mongoose.mongo && mongoose.mongo.BSON && mongoose.mongo.BSON.EJSON) || null;
}

function serializeDocs(docs) {
  const EJSON = getEjson();
  return EJSON ? EJSON.stringify(docs, null, 2) : JSON.stringify(docs, null, 2);
}

function deserializeDocs(raw) {
  const EJSON = getEjson();
  return EJSON ? EJSON.parse(raw) : JSON.parse(raw);
}

function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

/**
 * Exports all non-system collections from the connected Mongoose DB to outDir with SHA-256 manifest.
 */
async function backupDatabase({ uri, outDir }) {
  const ownConn = mongoose.connection.readyState !== 1;
  if (ownConn) {
    if (!uri) throw new Error('MONGO_URI is required for backup.');
    await mongoose.connect(uri);
  }

  try {
    fs.mkdirSync(outDir, { recursive: true });
    const db = mongoose.connection.db;
    const collections = await db.listCollections().toArray();
    const manifestCollections = [];

    for (const col of collections) {
      if (col.name.startsWith('system.')) continue;
      const docs = await db.collection(col.name).find({}).toArray();
      const payload = Buffer.from(serializeDocs(docs), 'utf8');
      const fileName = `${col.name}.ejson`;
      fs.writeFileSync(path.join(outDir, fileName), payload);
      manifestCollections.push({
        name: col.name,
        fileName,
        count: docs.length,
        sha256: sha256Buffer(payload),
      });
    }

    const manifest = {
      version: 1,
      createdAt: new Date().toISOString(),
      databaseName: db.databaseName,
      collections: manifestCollections,
    };
    fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
    return manifest;
  } finally {
    if (ownConn) {
      await mongoose.disconnect();
    }
  }
}

/**
 * Verifies SHA-256 checksums against manifest.json and restores collections into target DB.
 */
async function restoreDatabase({ uri, inDir, dropBeforeRestore = true }) {
  const manifestPath = path.join(inDir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Backup manifest not found at ${manifestPath}`);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  const ownConn = mongoose.connection.readyState !== 1;
  if (ownConn) {
    if (!uri) throw new Error('MONGO_URI is required for restore.');
    await mongoose.connect(uri);
  }

  try {
    const db = mongoose.connection.db;
    const restoredSummary = [];

    for (const entry of manifest.collections || []) {
      const filePath = path.join(inDir, entry.fileName);
      if (!fs.existsSync(filePath)) {
        throw new Error(`Missing backup collection file: ${entry.fileName}`);
      }
      const rawBuf = fs.readFileSync(filePath);
      const actualHash = sha256Buffer(rawBuf);
      if (actualHash !== entry.sha256) {
        throw new Error(`Checksum verification failed for ${entry.name}: backup may be tampered or corrupt.`);
      }

      const docs = deserializeDocs(rawBuf.toString('utf8'));
      const collection = db.collection(entry.name);
      if (dropBeforeRestore) {
        await collection.deleteMany({});
      }
      if (Array.isArray(docs) && docs.length > 0) {
        await collection.insertMany(docs, { ordered: true });
      }
      restoredSummary.push({ name: entry.name, count: docs.length });
    }

    return { restoredAt: new Date().toISOString(), collections: restoredSummary };
  } finally {
    if (ownConn) {
      await mongoose.disconnect();
    }
  }
}

async function runCli() {
  const args = process.argv.slice(2);
  const modeBackup = args.includes('--backup');
  const modeRestore = args.includes('--restore');
  const outIdx = args.indexOf('--out');
  const inIdx = args.indexOf('--in');
  const uri = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/careflow';

  if (modeBackup) {
    const outDir = outIdx >= 0 ? args[outIdx + 1] : path.join(process.cwd(), 'backups', `backup-${Date.now()}`);
    const manifest = await backupDatabase({ uri, outDir: path.resolve(outDir) });
    console.log(JSON.stringify({ ok: true, mode: 'backup', outDir, manifest }, null, 2));
    return;
  }

  if (modeRestore) {
    const inDir = inIdx >= 0 ? args[inIdx + 1] : '';
    if (!inDir) throw new Error('--in <backupDir> is required with --restore');
    const summary = await restoreDatabase({ uri, inDir: path.resolve(inDir) });
    console.log(JSON.stringify({ ok: true, mode: 'restore', summary }, null, 2));
    return;
  }

  console.error('Usage: node scripts/backupRestore.js --backup --out <dir> | --restore --in <dir>');
  process.exit(1);
}

if (require.main === module) {
  runCli().catch((err) => {
    console.error('Backup/Restore failed:', err.message);
    process.exit(1);
  });
}

module.exports = {
  backupDatabase,
  restoreDatabase,
};
