const test = require('node:test');
const assert = require('node:assert/strict');
const { buildSync } = require('esbuild');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');
function load(entry) {
  const result = buildSync({entryPoints:[entry],bundle:true,platform:'node',packages:'external',write:false});
  const mod = {exports:{}};
  new Function('module','exports','require',result.outputFiles[0].text)(mod,mod.exports,require);
  return mod.exports;
}
const {matchStudent,session,sign} = load('netlify/lib/access.ts');
const {default:portal,handlePortal:handler,studentAction} = load('netlify/functions/admin-proxy.ts');
const {parseAttendance} = load('src/services/attendanceParser.ts');
const email = 'sample@sbjit.edu.in';
const student = {name:'Example',usn:'A1',college_email:email,personal_email:'sample@example.org'};
const secret = 'a'.repeat(40);
Object.assign(process.env,{PORTAL_SESSION_SECRET:secret,PORTAL_SCRIPT_SECRET:'b'.repeat(40),
  GOOGLE_SHEETS_ADMIN_API_URL:'https://script.google.com/test',GOOGLE_SHEETS_ADMIN_ID:'test',
  GOOGLE_SHEETS_SEATING_ID:'seats',GOOGLE_SHEETS_SEM4_ID:'marks',ADMIN_EMAIL:'admin@example.org',ADMIN_EMAILS:''});
const request = (input,who=email) => handler({httpMethod:'POST',headers:{'x-portal':'1',
  cookie:'__Host-portal='+sign(who,Date.now()+120000,secret)},body:JSON.stringify(input)});

test('signed-out sessions distinguish missing configuration from a missing cookie',async t=>{
  const event={httpMethod:'GET',headers:{'x-portal':'1'},queryStringParameters:{action:'SESSION'}};
  const log=t.mock.method(console,'error',()=>{});
  try {
    assert.equal((await handler(event)).statusCode,401);
    process.env.PORTAL_SESSION_SECRET='short-private-value';
    const unavailable=await handler(event);
    assert.equal(unavailable.statusCode,503);
    assert.equal(JSON.parse(unavailable.body).code,'AUTH_UNAVAILABLE');
    assert.doesNotMatch(unavailable.body,/SECRET|short-private-value/);
    assert.doesNotMatch(JSON.stringify(log.mock.calls[0].arguments),/short-private-value/);
    delete process.env.PORTAL_SCRIPT_SECRET;
    const settings=await handler({...event,queryStringParameters:{action:'SETTINGS'}});
    assert.equal(settings.statusCode,502);
    assert.match(log.mock.calls[1].arguments[0],/PORTAL_SCRIPT_SECRET/);
  } finally {
    process.env.PORTAL_SESSION_SECRET=secret;
    process.env.PORTAL_SCRIPT_SECRET='b'.repeat(40);
  }
});
test('session expires and a changed signature is rejected',()=>{
  const token = sign(email,Date.now()+120000,secret);
  assert.equal(session(token,secret),email);
  assert.throws(()=>session(token+'x',secret));
  assert.throws(()=>session(sign(email,Date.now()-1,secret),secret));
});
test('roster checks reject personal email, duplicate rows, maintenance and blocked identifiers',()=>{
  assert.equal(matchStudent(email,[student],[],false),student);
  assert.throws(()=>matchStudent(student.personal_email,[student],[],false));
  assert.throws(()=>matchStudent(email,[student,student],[],false));
  assert.throws(()=>matchStudent(email,[student],[],true));
  for (const id of [email,'a1',student.personal_email]) assert.throws(()=>matchStudent(email,[student],[['',id]],false));
});
test('student change requests use server identity and pending status',()=>{
  const out = studentAction({action:'ADD_REQUEST',request:{status:'APPROVED',student_usn:'B2'}},student,'POST');
  assert.equal(out.request.student_usn,'A1');
  assert.equal(out.request.status,'PENDING');
  assert.throws(()=>studentAction({action:'SET_LOCK'},student,'POST'));
  const formOut = studentAction({action:'SUBMIT_FORM',formId:'frm-1',answers:{q1:'ok'},student:{usn:'B2',name:'Fake'}},student,'POST');
  assert.equal(formOut.student.usn,'A1');
  assert.equal(formOut.student.name,'Example');
  assert.equal(formOut.student.email,email);
  assert.throws(()=>studentAction({action:'SAVE_FORM',form:{title:'X'}},student,'POST'));
  assert.throws(()=>studentAction({action:'DELETE_FORM',formId:'frm-1'},student,'POST'));
});
test('attendance thresholds',()=>{
  const rows = parseAttendance('Sr,USN,Name,Average\n1,A1,First,75\n2,B2,Second,65\n3,C3,Third,64.9',4,'total_only');
  assert.deepEqual(rows.map(r=>r.status),['Safe','Warning','Critical']);
});
test('private records and admin writes through the function',async t=>{
  const calls=[];
  t.mock.method(global,'fetch',async (_,options)=>{
    const msg=JSON.parse(options.body);
    calls.push(msg.op);
    if(msg.op==='access')return Response.json({success:true,locked:false,blocked:[],csv:'Sr,USN,Name,Email\n1,A1,First,'+email+'\n2,B2,Second,other@sbjit.edu.in'});
    if(msg.op==='records_verified'){
      if(msg.data.kind==='profile')return Response.json({success:true,student:{usn:'A1',email},csv:['Sr,USN,Name,Email\n1,A1,First,'+email+'\n2,B2,Second,other@sbjit.edu.in']});
      return Response.json({success:true,student:{usn:'A1',email},csv:['USN,Name,SGPA\nA1,First,8.25\nB2,Second,9.25']});
    }
    if(msg.op==='get_verified')return Response.json({success:true,entries:[{usn:'A1'}]});
    if(msg.op==='GET')return Response.json({success:true,entries:[{usn:'B2'},{usn:'A1'}]});
    if(msg.op==='sheets')return Response.json({success:true,csv:['USN,Name,SGPA\nA1,First,8.25\nB2,Second,9.25']});
    return new Response('<html>unconfirmed</html>');
  });
  const profile=await request({action:'RECORDS',kind:'profile',usn:'B2'});
  assert.deepEqual(JSON.parse(profile.body).data.map(row=>row.usn),['A1']);
  const data=JSON.parse((await request({action:'RECORDS',kind:'marks',semester:4,usn:'B2'})).body).data;
  assert.equal(data.length,1);
  assert.equal(data[0].summary.sgpa,'8.25');
  assert.equal(data[0].usn,'A1');
  assert.equal((await request({action:'SET_LOCK'})).statusCode,403);
  assert.equal((await request({action:'SET_LOCK'},'admin@example.org')).statusCode,502);
  const seats = await handler({httpMethod:'GET',headers:{'x-portal':'1',cookie:'__Host-portal='+sign(email,Date.now()+60000,secret)},queryStringParameters:{action:'GET_EXAM_SEATING',semester:'4'}});
  assert.deepEqual(JSON.parse(seats.body).entries,[{usn:'A1'}]);
  assert.equal(calls.filter(c=>c==='POST').length,1);
  assert.equal(calls.filter(c=>c==='records_verified').length,2);
  assert.equal(calls.filter(c=>c==='get_verified').length,1);
});
test('anonymous requests and missing request header fail closed',async()=>{
  for (const headers of [{},{'x-portal':'1'}]){
    assert.equal((await handler({httpMethod:'GET',headers,queryStringParameters:{action:'GET_ALL'}})).statusCode,401);
  }
});
test('all script entry points reject unsigned requests',()=>{
  for(const name of ['Code','TimetableSheet','ExamDatesSheet']){
    const context = vm.createContext({PropertiesService:{getScriptProperties:()=>({getProperty:()=>secret})}});
    vm.runInContext(readFileSync('google-apps-script/'+name+'.gs','utf8'),context);
    context.jsonResponse = obj=>obj;
    assert.equal(context.doGet({}).success,false);
    assert.equal(context.doPost({postData:{contents:'{}'}}).success,false);
  }
});
test('Netlify entry point preserves signed-out status, headers and logout cookie',async()=>{
  const url='https://example.test/api/admin-proxy';
  const headers={'X-Portal':'1'};
  const sessionResponse=await portal(new Request(url+'?action=SESSION',{headers}));
  assert.equal(sessionResponse.status,401);
  assert.equal(sessionResponse.headers.get('X-Portal-API'),'web-1');
  const logout=await portal(new Request(url,{method:'POST',headers,body:JSON.stringify({action:'LOGOUT'})}));
  assert.equal(logout.status,200);
  assert.match(logout.headers.get('set-cookie'),/Max-Age=0/);
  assert.equal((await logout.json()).success,true);
});
