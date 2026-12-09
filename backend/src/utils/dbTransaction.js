const mongoose = require('mongoose');

/**
 * Executes work inside a MongoDB ACID transaction when running on a replica set or mongos.
 * Falls back gracefully to null session (standalone topology) so compensating atomic guards apply.
 */
async function runWithOptionalTransaction(workFn) {
  let session = null;
  try {
    session = await mongoose.startSession();
    let result;
    await session.withTransaction(async () => {
      result = await workFn(session);
    });
    return result;
  } catch (err) {
    const isStandaloneUnsupported =
      err?.code === 20 ||
      err?.codeName === 'IllegalOperation' ||
      String(err?.message || '').includes('Transaction numbers are only allowed');

    if (isStandaloneUnsupported) {
      return await workFn(null);
    }
    throw err;
  } finally {
    if (session) {
      await session.endSession();
    }
  }
}

module.exports = {
  runWithOptionalTransaction,
};
