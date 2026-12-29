'use strict';
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');

module.exports = async function legacyCompatibility(ctx) {
  const { test, request, expectStatus, signIn, password, email, Pharmacy, User, noCredentials } = ctx;
  await test('legacy active user without persisted status can sign in and use own inventory', async()=>{
    const tenant = await Pharmacy.create({name:'QA legacy pharmacy'});
    const address = email('legacy-active');
    const stored = await User.collection.insertOne({
      name:'QA legacy admin', email:address, password:await bcrypt.hash(password,12),
      role:'admin', pharmacyId:tenant._id, authVersion:0, createdAt:new Date(), updatedAt:new Date(),
    });
    assert.equal((await User.collection.findOne({_id:stored.insertedId})).status,undefined,'fixture must not have status on disk');
    const active = await signIn(address);
    assert.equal(active.user.role,'admin'); assert.equal(active.user.status,'active');
    assert.equal(active.user.pharmacyId,String(tenant._id));
    const me=expectStatus(await request('GET','/auth/me',active.token),200);
    assert.equal(me.user.status,'active');
    const team=expectStatus(await request('GET','/users',active.token),200);
    assert.equal(team.users.length,1); assert.equal(team.users[0].status,'active'); noCredentials(team);
    const stock=expectStatus(await request('GET','/batches',active.token),200);
    assert.equal(stock.total,0);
  });
};
