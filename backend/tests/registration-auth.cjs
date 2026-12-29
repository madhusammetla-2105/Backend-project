'use strict';
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

module.exports = async function authTests(ctx) {
  const { test, request, expectStatus, register, signIn, requestJoin, approve, onboard, findTeamUser, users, password, email, noCredentials, id, User, Pharmacy } = ctx;
  await test('health endpoint confirms live database', async()=>expectStatus(await request('GET','/health'),200));
  await test('protected inventory rejects anonymous request',async()=>expectStatus(await request('GET','/batches'),401));
  await test('protected inventory rejects forged token',async()=>expectStatus(await request('GET','/batches','not.a.valid-token'),401));
  await test('no setup token/bootstrap endpoint is required or exposed',async()=>expectStatus(await request('POST','/auth/bootstrap',null,{}),404));
  const newPharmacy = {name:'QA Admin A', role:'admin', pharmacyName:'QA Pharmacy A'};
  await test('new pharmacy registration is admin-only and validates input',async()=>{
    for(const role of ['clerk','pharmacist','unknown']) {
      expectStatus(await register(email(`creator-${role}`),{...newPharmacy,role}),400);
    }
    expectStatus(await register(email('no-pharmacy'),{role:'admin'}),400);
    expectStatus(await register('not-an-email',{...newPharmacy}),400);
    expectStatus(await register(email('weak-password'),{...newPharmacy,password:'x'}),400);
    expectStatus(await register(email('empty-name'),{...newPharmacy,pharmacyName:' '}),400);
  });
  await test('direct admin registration creates exactly one new pharmacy even concurrently',async()=>{
    const addr=email('admin-a');
    const attempts=await Promise.all([register(addr,newPharmacy),register(addr,newPharmacy)]);
    assert.equal(attempts.filter(x=>x.status===201).length,1);
    assert.ok(attempts.every(x=>[201,409].includes(x.status)), 'concurrent registration must not cause server errors');
    assert.equal(await User.countDocuments({email:addr}),1);
    assert.equal(await Pharmacy.countDocuments({name:newPharmacy.pharmacyName}),1,'failed transaction created an orphan pharmacy');
    users.admin=await signIn(addr);
    assert.equal(users.admin.user.role,'admin');
    assert.equal(users.admin.user.pharmacyName,newPharmacy.pharmacyName);
    assert.equal(users.admin.user.status,'active');
  });
  if(!users.admin) throw new Error('Cannot continue: direct admin registration failed');
  await test('second admin can directly register an independent pharmacy without first-admin token',async()=>{
    const addr=email('admin-b');
    expectStatus(await register(addr,{name:'QA Admin B',role:'admin',pharmacyName:'QA Pharmacy B'}),201);
    users.otherAdmin=await signIn(addr);
    assert.equal(users.otherAdmin.user.role,'admin');
    assert.equal(users.otherAdmin.user.status,'active');
    assert.notEqual(String(users.otherAdmin.user.pharmacyId),String(users.admin.user.pharmacyId));
    const team=expectStatus(await request('GET','/users',users.otherAdmin.token),200);
    assert.equal(team.users.length,1);
    assert.equal(team.users[0].email,addr);
  });
  if(!users.otherAdmin) throw new Error('Cannot continue: second pharmacy registration failed');
  await test('registration rejects duplicate emails case-insensitively',async()=>{
    expectStatus(await register(email('admin-a').toUpperCase(),{role:'admin',pharmacyName:'QA Duplicate'}),409);
    assert.equal(await Pharmacy.countDocuments({name:'QA Duplicate'}),0);
  });
  await test('first administrator stored password hash, login normalizes email, and response omits credentials',async()=>{
    const actual=await User.findOne({email:email('admin-a')}).select('+password');
    assert.notEqual(actual.password,password);
    assert.ok(await bcrypt.compare(password,actual.password));
    const verified=await signIn(email('admin-a').toUpperCase());
    assert.equal(verified.user.id,users.admin.user.id);
    noCredentials(verified.user);
  });
  await test('wrong password rejected', async()=>expectStatus(await request('POST','/auth/login',null,{email:email('admin-a'),password:'Incorrect-password!42'}),401));
  await test('malformed login body rejected',async()=>expectStatus(await request('POST','/auth/login',null,{email:{$ne:null},password}),400,401));
  await test('join registration rejects missing or nonexistent pharmacy, unsafe role and conflicting pharmacy fields',async()=>{
    expectStatus(await register(email('no-tenant'),{role:'clerk'}),400);
    expectStatus(await register(email('nonexistent'),{role:'clerk',pharmacyId:String(new mongoose.Types.ObjectId())}),400,404);
    expectStatus(await register(email('invalid-id'),{role:'clerk',pharmacyId:{$ne:null}}),400,404);
    expectStatus(await register(email('invalid-role'),{role:'superadmin',pharmacyId:users.admin.user.pharmacyId}),400);
    expectStatus(await register(email('ambiguous'),{role:'admin',pharmacyId:users.admin.user.pharmacyId,pharmacyName:'Another'}),400);
  });
  await test('clerk direct registration requests membership, remains pending, and does not receive a token', async()=>{
    await requestJoin(email('clerk'),users.admin,'clerk');
    const member=await findTeamUser(users.admin,email('clerk'));
    assert.equal(member.status,'pending'); assert.equal(member.role,'clerk');
    assert.equal(String(member.pharmacyId),String(users.admin.user.pharmacyId));
    noCredentials(member);
    expectStatus(await request('POST','/auth/login',null,{email:email('clerk'),password}),403);
    expectStatus(await request('POST','/auth/login',null,{email:email('clerk'),password:'incorrect'}),401);
    expectStatus(await request('POST',`/users/${id(member)}/approve`,null),401);
    expectStatus(await request('POST',`/users/${id(member)}/reject`,null),401);
  });
  await test('pending membership denies even a correctly signed synthetic JWT',async()=>{
    // Sign with the local disposable test secret to verify authorization also checks DB membership status.
    const jwt=require('jsonwebtoken');
    const {issuer,audience}=require('../src/utils/authPayload');
    const member=await User.findOne({email:email('clerk')});
    assert.equal(member.role,'pending','stored pending account must remain unauthorized even on rollback');
    assert.equal(member.requestedRole,'clerk');
    assert.equal(member.status,'pending');
    const validJWT=jwt.sign({ver:member.authVersion??0},process.env.JWT_SECRET,{algorithm:'HS256',subject:String(member._id),issuer,audience,expiresIn:'1h'});
    for(const route of ['/auth/me','/batches','/users']) expectStatus(await request('GET',route,validJWT),401,403);
  });
  await test('foreign admin cannot list, approve or reject pending member of another pharmacy',async()=>{
    const pending=await findTeamUser(users.admin,email('clerk'));
    const other=expectStatus(await request('GET','/users',users.otherAdmin.token),200);
    assert.ok(!other.users.some(user=>id(user)===id(pending)));
    expectStatus(await request('POST',`/users/${id(pending)}/approve`,users.otherAdmin.token),404);
    expectStatus(await request('POST',`/users/${id(pending)}/reject`,users.otherAdmin.token),404);
    expectStatus(await request('PUT',`/users/${id(pending)}`,users.admin.token,{status:'active'}),400,403);
    expectStatus(await request('POST','/auth/login',null,{email:email('clerk'),password}),403);
  });
  await test('same-pharmacy admin approval activates clerk and permits first login',async()=>{
    const member=await approve(users.admin,email('clerk'));
    users.clerk=await signIn(email('clerk'));
    assert.equal(id(member),id(users.clerk.user));
    const stored=await User.findById(id(member));
    assert.equal(stored.role,'clerk'); assert.equal(stored.status,'active');
    assert.ok(!stored.requestedRole,'approved member still has pending requestedRole');
    assert.equal(users.clerk.user.role,'clerk');
    assert.equal(users.clerk.user.status,'active');
    assert.equal(String(users.clerk.user.pharmacyId),String(users.admin.user.pharmacyId));
    expectStatus(await request('POST',`/users/${id(member)}/approve`,users.admin.token),404,409);
    expectStatus(await request('POST',`/users/${id(member)}/reject`,users.admin.token),404,409);
  });
  if(!users.clerk) throw new Error('Cannot continue: clerk onboarding failed');
  await test('requester cannot force active status or obtain a token through additional registration fields',async()=>{
    const addr=email('status-forge');
    const result=await register(addr,{role:'admin',pharmacyId:users.admin.user.pharmacyId,status:'active',authVersion:0,approved:true});
    if(result.status===202) {
      assert.ok(!result.body.token); assert.equal(result.body.pending,true);
      expectStatus(await request('POST','/auth/login',null,{email:addr,password}),403);
      assert.equal((await findTeamUser(users.admin,addr)).status,'pending');
    } else expectStatus(result,400,403);
  });
  await test('two simultaneous join registrations cannot create duplicate pending members',async()=>{
    const addr=email('same-join');
    const payload={role:'clerk',pharmacyId:users.admin.user.pharmacyId};
    const responses=await Promise.all([register(addr,payload),register(addr,payload)]);
    assert.equal(responses.filter(r=>r.status===202).length,1);
    assert.ok(responses.every(r=>[202,409].includes(r.status)));
    assert.equal(await User.countDocuments({email:addr}),1);
    expectStatus(await request('POST','/auth/login',null,{email:addr,password}),403);
  });
  await test('non-admin cannot approve or reject a pending account',async()=>{
    const addr=email('same-join'); const pending=await findTeamUser(users.admin,addr);
    expectStatus(await request('POST',`/users/${id(pending)}/approve`,users.clerk.token),403);
    expectStatus(await request('POST',`/users/${id(pending)}/reject`,users.clerk.token),403);
    assert.equal((await findTeamUser(users.admin,addr)).status,'pending');
  });
  await test('admin rejections delete pending request and prevent login; stale decisions fail',async()=>{
    const addr=email('reject-me'); await requestJoin(addr,users.admin,'pharmacist');
    const pending=await findTeamUser(users.admin,addr);
    expectStatus(await request('POST',`/users/${id(pending)}/reject`,users.admin.token),200);
    expectStatus(await request('POST','/auth/login',null,{email:addr,password}),401);
    expectStatus(await request('POST',`/users/${id(pending)}/reject`,users.admin.token),404,409);
    expectStatus(await request('POST',`/users/${id(pending)}/approve`,users.admin.token),404,409);
    assert.equal(await User.countDocuments({email:addr}),0);
  });
  await test('concurrent approval and rejection resolve exactly once with no contradictory decision',async()=>{
    const addr=email('race-decision'); await requestJoin(addr,users.admin,'clerk');
    const pending=await findTeamUser(users.admin,addr);
    const [approval,rejection]=await Promise.all(['approve','reject'].map(action=>request('POST',`/users/${id(pending)}/${action}`,users.admin.token)));
    assert.equal([approval,rejection].filter(r=>r.status===200).length,1);
    assert.ok([approval,rejection].every(r=>[200,404,409].includes(r.status)));
    if(approval.status===200) {
      const result=await signIn(addr); assert.equal(result.user.status,'active');
    } else expectStatus(await request('POST','/auth/login',null,{email:addr,password}),401);
  });
  await test('existing-pharmacy Admin registration also requires approval and grants role only afterward',async()=>{
    const addr=email('joined-admin'); await requestJoin(addr,users.admin,'admin');
    expectStatus(await request('POST','/auth/login',null,{email:addr,password}),403);
    const pending=await findTeamUser(users.admin,addr); assert.equal(pending.role,'admin');
    await approve(users.admin,addr);
    users.joinedAdmin=await signIn(addr);
    assert.equal(users.joinedAdmin.user.role,'admin');
    assert.equal(String(users.joinedAdmin.user.pharmacyId),String(users.admin.user.pharmacyId));
    expectStatus(await request('GET','/users',users.joinedAdmin.token),200);
    const newStaff=email('approved-by-joined'); await requestJoin(newStaff,users.admin,'clerk');
    await approve(users.joinedAdmin,newStaff);
    assert.equal((await signIn(newStaff)).user.role,'clerk');
  });
  await test('same-tenant pharmacist and second-tenant pharmacist onboarding requires approval',async()=>{
    await onboard('pharmacist',users.admin,'pharmacist');
    await onboard('otherPharmacist',users.otherAdmin,'pharmacist');
  });
  if(!users.pharmacist||!users.otherPharmacist) throw new Error('Cannot continue: pharmacist onboarding failed');
  await test('current user route reads pharmacy and role from authenticated identity',async()=>{
    const me=expectStatus(await request('GET','/auth/me',users.clerk.token),200);
    assert.equal(me.user.role,'clerk'); assert.equal(String(me.user.pharmacyId),String(users.admin.user.pharmacyId));
    noCredentials(me);
  });
  await test('admin can list own team, cannot see other pharmacy users or credentials',async()=>{
    const own=expectStatus(await request('GET','/users',users.admin.token),200);
    assert.ok(own.users.some(x=>id(x)===id(users.clerk.user)));
    assert.ok(own.users.some(x=>id(x)===id(users.pharmacist.user)));
    assert.ok(!own.users.some(x=>id(x)===id(users.otherAdmin.user)));
    assert.ok(!own.users.some(x=>id(x)===id(users.otherPharmacist.user)));
    noCredentials(own);
  });
  await test('non-admin cannot read user directory',async()=>expectStatus(await request('GET','/users',users.pharmacist.token),403));
  await test('admin cannot read/edit/delete another pharmacy staff member',async()=>{
    const target=`/users/${id(users.otherPharmacist.user)}`;
    expectStatus(await request('GET',target,users.admin.token),404);
    expectStatus(await request('PUT',target,users.admin.token,{role:'clerk'}),404);
    expectStatus(await request('DELETE',target,users.admin.token),404);
  });
  await test('admin cannot promote staff through general role update, transfer tenants, or self-delete',async()=>{
    const target=`/users/${id(users.clerk.user)}`;
    expectStatus(await request('PUT',target,users.admin.token,{role:'admin'}),400,403);
    const res=await request('PUT',target,users.admin.token,{pharmacyId:users.otherAdmin.user.pharmacyId});
    assert.ok([200,400,403].includes(res.status));
    const unchanged=await User.findById(id(users.clerk.user));
    assert.equal(String(unchanged.pharmacyId),String(users.admin.user.pharmacyId));
    expectStatus(await request('DELETE',`/users/${id(users.admin.user)}`,users.admin.token),400,403);
  });
  await test('admin can update staff role and immediately revoke stale token',async()=>{
    await onboard('demotion',users.admin,'pharmacist');
    const target=`/users/${id(users.demotion.user)}`;
    expectStatus(await request('PUT',target,users.admin.token,{role:'clerk',name:'QA Updated'}),200);
    expectStatus(await request('GET','/auth/me',users.demotion.token),401);
    expectStatus(await request('GET','/batches/audit/summary',users.demotion.token),401);
    const fresh=await signIn(email('demotion'));
    assert.equal(fresh.user.role,'clerk'); assert.equal(fresh.user.name,'QA Updated');
    expectStatus(await request('GET','/batches/audit/summary',fresh.token),403);
  });
  await test('admin can delete staff; deleted token and login fail immediately',async()=>{
    await onboard('deletion',users.admin,'clerk');
    expectStatus(await request('DELETE',`/users/${id(users.deletion.user)}`,users.admin.token),200,204);
    expectStatus(await request('GET','/auth/me',users.deletion.token),401);
    expectStatus(await request('GET','/batches',users.deletion.token),401);
    expectStatus(await request('POST','/auth/login',null,{email:email('deletion'),password}),401);
  });
  await test('logout immediately invalidates bearer token and fresh login creates a valid session',async()=>{
    const logged=await onboard('logout',users.admin,'clerk');
    expectStatus(await request('POST','/auth/logout',logged.token),200);
    expectStatus(await request('GET','/auth/me',logged.token),401);
    const refreshed=await signIn(email('logout'));
    expectStatus(await request('GET','/auth/me',refreshed.token),200);
  });
  await test('authentication rate limit rejects excess attempts with retry guidance',async()=>{
    const RateLimit=require('../src/models/AuthRateLimit');
    // Clear only the random QA database's rate-limit counters, not any external data.
    await RateLimit.deleteMany({});
    process.env.AUTH_RATE_LIMIT_MAX='2';
    try {
      const invalid={email:email('rate-limit'),password};
      expectStatus(await request('POST','/auth/login',null,invalid),401);
      expectStatus(await request('POST','/auth/login',null,invalid),401);
      const limited=await request('POST','/auth/login',null,invalid);
      expectStatus(limited,429);
      assert.ok(Number(limited.headers.get('retry-after'))>0,'missing Retry-After');
    } finally {process.env.AUTH_RATE_LIMIT_MAX='2000';}
  });
};
