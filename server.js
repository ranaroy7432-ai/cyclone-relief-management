require('dotenv').config();
const express = require('express');
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const helmet = require('helmet');
const path = require('path');
const app = express();
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const pool = mysql.createPool({
  host: process.env.DB_HOST, port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER, password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME || 'cyclone_relief', waitForConnections: true,
  connectionLimit: 10, queueLimit: 0, allowPublicKeyRetrieval: true
});
const secret = process.env.JWT_SECRET;
if (!secret) console.warn('WARNING: JWT_SECRET is not set. Configure it before deployment.');
const asyncRoute = fn => (req,res,next) => Promise.resolve(fn(req,res,next)).catch(next);
const auth = asyncRoute(async (req,res,next) => {
  const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) return res.status(401).json({error:'Please sign in.'});
  try {
    const decoded = jwt.verify(token, secret);
    const [rows] = await pool.query('SELECT user_id,name,email,role,active FROM users WHERE user_id=?', [decoded.id]);
    if (!rows.length || !rows[0].active) return res.status(401).json({error:'Account is inactive.'});
    req.user = rows[0]; next();
  } catch { return res.status(401).json({error:'Session expired. Please sign in again.'}); }
});
const allow = (...roles) => (req,res,next) => roles.includes(req.user.role) ? next() : res.status(403).json({error:'You do not have permission for this action.'});
const log = (userId, action, details='') => pool.query('INSERT INTO activity_log(user_id,action,details) VALUES(?,?,?)',[userId,action,details]).catch(()=>{});
const clean = v => String(v ?? '').trim();

app.get('/api/health', asyncRoute(async (_req,res)=>{ await pool.query('SELECT 1'); res.json({ok:true,service:'Cyclone Relief Camp API'}); }));
app.post('/api/auth/login', asyncRoute(async (req,res)=>{
  const email=clean(req.body.email).toLowerCase(), password=String(req.body.password||'');
  const [rows]=await pool.query('SELECT * FROM users WHERE email=? AND active=1',[email]);
  if (!rows.length || !(await bcrypt.compare(password,rows[0].password_hash))) return res.status(401).json({error:'Invalid email or password.'});
  const u=rows[0], token=jwt.sign({id:u.user_id},secret,{expiresIn:'12h'});
  log(u.user_id,'LOGIN','Signed in'); res.json({token,user:{id:u.user_id,name:u.name,email:u.email,role:u.role}});
}));
app.get('/api/auth/me',auth,(req,res)=>res.json({user:req.user}));

app.get('/api/dashboard',auth,asyncRoute(async (_req,res)=>{
  const [[camps]]=await pool.query('SELECT COUNT(*) total FROM camps WHERE status="Active"');
  const [[families]]=await pool.query('SELECT COUNT(*) total FROM families');
  const [[people]]=await pool.query('SELECT COALESCE(SUM(members_count),0) total FROM families');
  const [[beds]]=await pool.query('SELECT COALESCE(SUM(beds_allocated),0) used, COALESCE(SUM(c.capacity),0) capacity FROM camps c LEFT JOIN families f ON f.camp_id=c.camp_id');
  const [[stock]]=await pool.query('SELECT COUNT(*) total FROM inventory WHERE quantity<=low_stock_threshold');
  const [[vols]]=await pool.query('SELECT COUNT(*) total FROM volunteers WHERE active=1');
  const [recent]=await pool.query(`SELECT d.dist_id,d.quantity,d.distributed_at,f.head_name,i.item,c.name camp_name FROM distributions d JOIN families f ON f.family_id=d.family_id JOIN inventory i ON i.item_id=d.item_id JOIN camps c ON c.camp_id=f.camp_id ORDER BY d.distributed_at DESC LIMIT 8`);
  const [low]=await pool.query('SELECT i.*,c.name camp_name FROM inventory i JOIN camps c ON c.camp_id=i.camp_id WHERE i.quantity<=i.low_stock_threshold ORDER BY i.quantity ASC LIMIT 8');
  res.json({stats:{camps:camps.total,families:families.total,people:people.total,bedsUsed:beds.used,capacity:beds.capacity,lowStock:stock.total,volunteers:vols.total},recent,lowStock:low});
}));

app.get('/api/camps',auth,asyncRoute(async (_req,res)=>{const [r]=await pool.query(`SELECT c.*,COALESCE(SUM(f.beds_allocated),0) beds_used,COUNT(DISTINCT f.family_id) families FROM camps c LEFT JOIN families f ON f.camp_id=c.camp_id GROUP BY c.camp_id ORDER BY c.camp_id DESC`);res.json(r);}));
app.post('/api/camps',auth,allow('admin'),asyncRoute(async(req,res)=>{const {name,location,capacity,contact}=req.body;if(!clean(name)||!clean(location)||Number(capacity)<0)return res.status(400).json({error:'Camp name, location and valid capacity are required.'});const [r]=await pool.query('INSERT INTO camps(name,location,capacity,contact) VALUES(?,?,?,?)',[clean(name),clean(location),Number(capacity),clean(contact)]);log(req.user.user_id,'CREATE_CAMP',name);res.status(201).json({camp_id:r.insertId});}));
app.put('/api/camps/:id',auth,allow('admin'),asyncRoute(async(req,res)=>{const {name,location,capacity,contact,status}=req.body;await pool.query('UPDATE camps SET name=?,location=?,capacity=?,contact=?,status=? WHERE camp_id=?',[clean(name),clean(location),Number(capacity),clean(contact),status==='Inactive'?'Inactive':'Active',req.params.id]);res.json({ok:true});}));

app.get('/api/families',auth,asyncRoute(async(req,res)=>{const q=`%${clean(req.query.q)}%`;const [r]=await pool.query(`SELECT f.*,c.name camp_name FROM families f JOIN camps c ON c.camp_id=f.camp_id WHERE f.head_name LIKE ? OR CAST(f.family_id AS CHAR) LIKE ? OR f.phone LIKE ? ORDER BY f.created_at DESC`,[q,q,q]);res.json(r);}));
app.post('/api/families',auth,asyncRoute(async(req,res)=>{const {head_name,phone,address,camp_id,members_count,beds_allocated,priority,persons=[]}=req.body;const count=Math.max(1,Number(members_count)||1),beds=Math.max(0,Number(beds_allocated)||0);if(!clean(head_name)||!camp_id)return res.status(400).json({error:'Family head and camp are required.'});const conn=await pool.getConnection();try{await conn.beginTransaction();const [[camp]]=await conn.query('SELECT capacity,(SELECT COALESCE(SUM(beds_allocated),0) FROM families WHERE camp_id=c.camp_id) used FROM camps c WHERE camp_id=? FOR UPDATE',[camp_id]);if(!camp)throw new Error('Selected camp was not found.');if(camp.used+beds>camp.capacity)throw new Error('Not enough camp capacity for this bed allocation.');const [r]=await conn.query('INSERT INTO families(head_name,phone,address,camp_id,members_count,beds_allocated,priority,registered_by) VALUES(?,?,?,?,?,?,?,?)',[clean(head_name),clean(phone),clean(address),camp_id,count,beds,priority||'Normal',req.user.user_id]);for(const p of persons){if(clean(p.full_name))await conn.query('INSERT INTO persons(family_id,full_name,age,gender,health_note,priority) VALUES(?,?,?,?,?,?)',[r.insertId,clean(p.full_name),p.age===''?null:(Number(p.age)||null),p.gender||'Prefer not to say',clean(p.health_note),p.priority||'Normal']);}await conn.commit();log(req.user.user_id,'REGISTER_FAMILY',`Family ${r.insertId}`);res.status(201).json({family_id:r.insertId});}catch(e){await conn.rollback();throw e;}finally{conn.release();}}));
app.get('/api/persons',auth,asyncRoute(async(req,res)=>{const q=`%${clean(req.query.q)}%`;const [r]=await pool.query(`SELECT p.*,f.head_name,f.camp_id,c.name camp_name FROM persons p JOIN families f ON f.family_id=p.family_id JOIN camps c ON c.camp_id=f.camp_id WHERE p.full_name LIKE ? OR CAST(p.person_id AS CHAR) LIKE ? ORDER BY p.person_id DESC`,[q,q]);res.json(r);}));

app.get('/api/inventory',auth,asyncRoute(async(_req,res)=>{const [r]=await pool.query('SELECT i.*,c.name camp_name FROM inventory i JOIN camps c ON c.camp_id=i.camp_id ORDER BY i.item');res.json(r);}));
app.post('/api/inventory',auth,allow('admin','staff'),asyncRoute(async(req,res)=>{const {item,category,quantity,unit,low_stock_threshold,camp_id}=req.body;if(!clean(item)||!camp_id||Number(quantity)<0)return res.status(400).json({error:'Item, camp and valid quantity are required.'});await pool.query(`INSERT INTO inventory(item,category,quantity,unit,low_stock_threshold,camp_id) VALUES(?,?,?,?,?,?) ON DUPLICATE KEY UPDATE quantity=VALUES(quantity),category=VALUES(category),unit=VALUES(unit),low_stock_threshold=VALUES(low_stock_threshold)`,[clean(item),clean(category)||'General',Number(quantity),clean(unit)||'units',Number(low_stock_threshold)||10,camp_id]);log(req.user.user_id,'UPDATE_STOCK',`${item}: ${quantity}`);res.status(201).json({ok:true});}));
app.patch('/api/inventory/:id/adjust',auth,allow('admin','staff'),asyncRoute(async(req,res)=>{const delta=Number(req.body.delta);if(!Number.isInteger(delta)||!delta)return res.status(400).json({error:'Enter a non-zero whole-number adjustment.'});const conn=await pool.getConnection();try{await conn.beginTransaction();const [[it]]=await conn.query('SELECT quantity,item FROM inventory WHERE item_id=? FOR UPDATE',[req.params.id]);if(!it)throw new Error('Inventory item not found.');if(it.quantity+delta<0)throw new Error('Stock cannot become negative.');await conn.query('UPDATE inventory SET quantity=quantity+? WHERE item_id=?',[delta,req.params.id]);await conn.commit();log(req.user.user_id,'ADJUST_STOCK',`${it.item}: ${delta}`);res.json({ok:true});}catch(e){await conn.rollback();throw e;}finally{conn.release();}}));
app.post('/api/distributions',auth,allow('admin','staff','volunteer'),asyncRoute(async(req,res)=>{const {family_id,item_id,quantity,notes}=req.body;const qty=Number(quantity);if(!family_id||!item_id||!Number.isInteger(qty)||qty<=0)return res.status(400).json({error:'Select a family, item and positive whole-number quantity.'});const conn=await pool.getConnection();try{await conn.beginTransaction();const [[it]]=await conn.query('SELECT * FROM inventory WHERE item_id=? FOR UPDATE',[item_id]);if(!it)throw new Error('Inventory item not found.');if(it.quantity<qty)throw new Error(`Insufficient stock. Available: ${it.quantity} ${it.unit}.`);const [[fam]]=await conn.query('SELECT family_id,camp_id FROM families WHERE family_id=?',[family_id]);if(!fam)throw new Error('Family not found.');if(fam.camp_id!==it.camp_id)throw new Error('The family and inventory item must belong to the same camp.');await conn.query('UPDATE inventory SET quantity=quantity-? WHERE item_id=?',[qty,item_id]);const [r]=await conn.query('INSERT INTO distributions(family_id,item_id,quantity,notes,issued_by) VALUES(?,?,?,?,?)',[family_id,item_id,qty,clean(notes),req.user.user_id]);await conn.commit();log(req.user.user_id,'DISTRIBUTE_RELIEF',`Distribution ${r.insertId}`);res.status(201).json({dist_id:r.insertId});}catch(e){await conn.rollback();throw e;}finally{conn.release();}}));
app.get('/api/distributions',auth,asyncRoute(async(_req,res)=>{const [r]=await pool.query(`SELECT d.*,f.head_name,i.item,i.unit,c.name camp_name,u.name issued_by_name FROM distributions d JOIN families f ON f.family_id=d.family_id JOIN inventory i ON i.item_id=d.item_id JOIN camps c ON c.camp_id=f.camp_id LEFT JOIN users u ON u.user_id=d.issued_by ORDER BY d.distributed_at DESC LIMIT 300`);res.json(r);}));

app.get('/api/health-records',auth,asyncRoute(async(_req,res)=>{const [r]=await pool.query(`SELECT h.*,p.full_name,p.person_id,f.head_name,u.name recorded_by_name FROM health_records h JOIN persons p ON p.person_id=h.person_id JOIN families f ON f.family_id=p.family_id LEFT JOIN users u ON u.user_id=h.recorded_by ORDER BY h.checkup_date DESC,h.health_id DESC`);res.json(r);}));
app.post('/api/health-records',auth,allow('admin','staff'),asyncRoute(async(req,res)=>{const {person_id,condition_note,treatment,checkup_date}=req.body;if(!person_id||!clean(condition_note)||!checkup_date)return res.status(400).json({error:'Person, medical note and check-up date are required.'});const [r]=await pool.query('INSERT INTO health_records(person_id,condition_note,treatment,checkup_date,recorded_by) VALUES(?,?,?,?,?)',[person_id,clean(condition_note),clean(treatment),checkup_date,req.user.user_id]);res.status(201).json({health_id:r.insertId});}));

app.get('/api/volunteers',auth,asyncRoute(async(_req,res)=>{const [r]=await pool.query('SELECT v.*,c.name camp_name FROM volunteers v JOIN camps c ON c.camp_id=v.camp_id ORDER BY v.vol_id DESC');res.json(r);}));
app.post('/api/volunteers',auth,allow('admin','staff'),asyncRoute(async(req,res)=>{const {full_name,phone,role,shift,camp_id}=req.body;if(!clean(full_name)||!clean(role)||!clean(shift)||!camp_id)return res.status(400).json({error:'Name, role, shift and camp are required.'});const [r]=await pool.query('INSERT INTO volunteers(full_name,phone,role,shift,camp_id) VALUES(?,?,?,?,?)',[clean(full_name),clean(phone),clean(role),clean(shift),camp_id]);res.status(201).json({vol_id:r.insertId});}));
app.post('/api/volunteers/:id/attendance',auth,allow('admin','staff'),asyncRoute(async(req,res)=>{const date=req.body.date||new Date().toISOString().slice(0,10),status=req.body.status||'Present';if(!['Present','Absent','On Leave'].includes(status))return res.status(400).json({error:'Invalid attendance status.'});await pool.query('INSERT INTO volunteer_attendance(vol_id,attendance_date,status,marked_by) VALUES(?,?,?,?) ON DUPLICATE KEY UPDATE status=VALUES(status),marked_by=VALUES(marked_by)',[req.params.id,date,status,req.user.user_id]);res.json({ok:true});}));
app.get('/api/attendance',auth,asyncRoute(async(_req,res)=>{const [r]=await pool.query('SELECT a.*,v.full_name FROM volunteer_attendance a JOIN volunteers v ON v.vol_id=a.vol_id ORDER BY attendance_date DESC LIMIT 200');res.json(r);}));

app.get('/api/users',auth,allow('admin'),asyncRoute(async(_req,res)=>{const [r]=await pool.query('SELECT user_id,name,email,role,active,created_at FROM users ORDER BY user_id DESC');res.json(r);}));
app.post('/api/users',auth,allow('admin'),asyncRoute(async(req,res)=>{const {name,email,password,role}=req.body;if(!clean(name)||!clean(email)||String(password||'').length<8||!['admin','staff','volunteer'].includes(role))return res.status(400).json({error:'Provide name, valid email, password (8+ characters), and role.'});const hash=await bcrypt.hash(password,12);const [r]=await pool.query('INSERT INTO users(name,email,password_hash,role) VALUES(?,?,?,?)',[clean(name),clean(email).toLowerCase(),hash,role]);log(req.user.user_id,'CREATE_USER',`${email} (${role})`);res.status(201).json({user_id:r.insertId});}));
app.patch('/api/users/:id/status',auth,allow('admin'),asyncRoute(async(req,res)=>{if(Number(req.params.id)===req.user.user_id)return res.status(400).json({error:'You cannot deactivate your own account.'});await pool.query('UPDATE users SET active=? WHERE user_id=?',[!!req.body.active,req.params.id]);res.json({ok:true});}));
app.get('/api/reports/summary',auth,asyncRoute(async(req,res)=>{const [camps]=await pool.query('SELECT c.camp_id,c.name,c.location,c.capacity,COALESCE(SUM(f.beds_allocated),0) beds_used,COUNT(DISTINCT f.family_id) families,COALESCE(SUM(f.members_count),0) people FROM camps c LEFT JOIN families f ON f.camp_id=c.camp_id GROUP BY c.camp_id ORDER BY c.name');const [dist]=await pool.query(`SELECT i.item,SUM(d.quantity) quantity,i.unit,COUNT(*) transactions FROM distributions d JOIN inventory i ON i.item_id=d.item_id GROUP BY i.item_id ORDER BY quantity DESC`);const [activity]=await pool.query('SELECT l.*,u.name user_name FROM activity_log l LEFT JOIN users u ON u.user_id=l.user_id ORDER BY l.created_at DESC LIMIT 100');res.json({camps,distribution:dist,activity});}));

app.get('*',(req,res)=>res.sendFile(path.join(__dirname,'public','index.html')));
app.use((err,_req,res,_next)=>{console.error(err);const msg=err.code==='ER_DUP_ENTRY'?'That email or record already exists.':(err.message||'Server error');res.status(err.status||400).json({error:msg});});

async function bootstrap(){
  try{
    await pool.query('SELECT 1');
    const email=process.env.ADMIN_EMAIL||'admin@cyclonerelief.local';
    const [rows]=await pool.query('SELECT user_id FROM users WHERE email=?',[email]);
    const configuredPassword=process.env.ADMIN_PASSWORD||'ChangeMe123!';
    if(!rows.length){const hash=await bcrypt.hash(configuredPassword,12);await pool.query('INSERT INTO users(name,email,password_hash,role) VALUES(?,?,?,?)',[process.env.ADMIN_NAME||'System Administrator',email,hash,'admin']);console.log(`Initial admin created: ${email}`);}
    else if(process.env.RESET_ADMIN_PASSWORD==='true'){const hash=await bcrypt.hash(configuredPassword,12);await pool.query('UPDATE users SET password_hash=?,active=TRUE,role=\'admin\' WHERE email=?',[hash,email]);console.log(`Admin password reset completed: ${email}`);}
    // Keep exactly the three requested login accounts; remove legacy demo logins.
    await pool.query('DELETE FROM users WHERE email IN (?,?,?)',
      ['admin@cyclonerelief.local','staff@cyclonerelief.local','volunteer@cyclonerelief.local']);
    const currentAccounts = [
      [process.env.ADMIN_NAME||'System Administrator',email,configuredPassword,'admin'],
      ['Relief Staff',process.env.STAFF_EMAIL||'staff@cyclone.local',process.env.STAFF_PASSWORD||'staff2026','staff'],
      ['Relief Volunteer',process.env.VOLUNTEER_EMAIL||'volunteer@cyclone.local',process.env.VOLUNTEER_PASSWORD||'volunteer2026','volunteer']
    ];
    for (const [name,mail,pwd,role] of currentAccounts) {
      const hash=await bcrypt.hash(pwd,12);
      await pool.query('INSERT INTO users(name,email,password_hash,role,active) VALUES(?,?,?,?,TRUE) ON DUPLICATE KEY UPDATE name=VALUES(name),password_hash=VALUES(password_hash),role=VALUES(role),active=TRUE',
        [name,mail,hash,role]);
    }
    console.log('Exactly three current user accounts are configured.');
    const [[campCount]]=await pool.query('SELECT COUNT(*) total FROM camps');
    if(Number(campCount.total)===0){
      const [c1]=await pool.query('INSERT INTO camps(name,location,capacity,contact) VALUES(?,?,?,?)',['Sundarban Relief Camp','Basanti, South 24 Parganas',120,'9000000001']);
      const [c2]=await pool.query('INSERT INTO camps(name,location,capacity,contact) VALUES(?,?,?,?)',['Kakdwip Community Camp','Kakdwip, South 24 Parganas',80,'9000000002']);
      const staffId=(await pool.query('SELECT user_id FROM users WHERE email=?',[process.env.STAFF_EMAIL||'staff@cyclone.local']))[0][0].user_id;
      const volunteerId=(await pool.query('SELECT user_id FROM users WHERE email=?',[process.env.VOLUNTEER_EMAIL||'volunteer@cyclone.local']))[0][0].user_id;
      const families=[
        ['Amit Das','9000000011','Basanti village',c1.insertId,4,2,'Urgent'],
        ['Mina Mondal','9000000012','Jharkhali',c1.insertId,3,2,'Child'],
        ['Rafiq Sheikh','9000000013','Gosaba',c1.insertId,5,3,'Normal'],
        ['Sabitri Naskar','9000000014','Kakdwip',c2.insertId,2,1,'Elderly'],
        ['Bimal Jana','9000000015','Namkhana',c2.insertId,4,2,'Patient']
      ];
      const familyIds=[];
      for(const x of families){const [r]=await pool.query('INSERT INTO families(head_name,phone,address,camp_id,members_count,beds_allocated,priority,registered_by) VALUES(?,?,?,?,?,?,?,?)',[...x,staffId]);familyIds.push(r.insertId);}
      const people=[
        [familyIds[0],'Amit Das',38,'Male','Minor injury','Urgent'],[familyIds[0],'Puja Das',34,'Female','', 'Normal'],[familyIds[0],'Riya Das',9,'Female','', 'Child'],[familyIds[0],'Rohan Das',5,'Male','', 'Child'],
        [familyIds[1],'Mina Mondal',31,'Female','','Normal'],[familyIds[1],'Arjun Mondal',7,'Male','','Child'],[familyIds[1],'Anika Mondal',3,'Female','','Child'],
        [familyIds[2],'Rafiq Sheikh',45,'Male','','Normal'],[familyIds[2],'Salma Sheikh',40,'Female','','Normal'],
        [familyIds[3],'Sabitri Naskar',68,'Female','Blood pressure monitoring','Elderly'],
        [familyIds[4],'Bimal Jana',52,'Male','Requires medical follow-up','Patient']
      ];
      for(const p of people) await pool.query('INSERT INTO persons(family_id,full_name,age,gender,health_note,priority) VALUES(?,?,?,?,?,?)',p);
      const stock=[
        ['Rice','Food',500,'kg',100,c1.insertId],['Drinking Water','Water',300,'litres',75,c1.insertId],['Dry Food Packets','Food',150,'packets',30,c1.insertId],['First Aid Kits','Medical',40,'kits',10,c1.insertId],
        ['Rice','Food',250,'kg',50,c2.insertId],['ORS Packets','Medical',100,'packets',20,c2.insertId]
      ];
      const itemIds=[];
      for(const x of stock){const [r]=await pool.query('INSERT INTO inventory(item,category,quantity,unit,low_stock_threshold,camp_id) VALUES(?,?,?,?,?,?)',x);itemIds.push(r.insertId);}
      const volunteerRows=[
        ['Kunal Roy','9000000021','Distribution Support','Morning',c1.insertId],
        ['Nisha Paul','9000000022','Medical Assistance','Evening',c1.insertId],
        ['Tapan Ghosh','9000000023','Camp Coordination','Morning',c2.insertId]
      ];
      const volIds=[];
      for(const v of volunteerRows){const [r]=await pool.query('INSERT INTO volunteers(full_name,phone,role,shift,camp_id) VALUES(?,?,?,?,?)',v);volIds.push(r.insertId);}
      await pool.query('INSERT INTO distributions(family_id,item_id,quantity,notes,issued_by) VALUES(?,?,?,?,?)',[familyIds[0],itemIds[0],25,'Initial emergency rice distribution',staffId]);
      await pool.query('UPDATE inventory SET quantity=quantity-25 WHERE item_id=?',[itemIds[0]]);
      await pool.query('INSERT INTO health_records(person_id,condition_note,treatment,checkup_date,recorded_by) VALUES((SELECT person_id FROM persons WHERE full_name=? LIMIT 1),?,?,CURDATE(),?)',['Amit Das','Minor injury','First aid provided',staffId]);
      await pool.query('INSERT INTO volunteer_attendance(vol_id,attendance_date,status,marked_by) VALUES(?,CURDATE(),?,?)',[volIds[0],'Present',staffId]);
      await pool.query('INSERT INTO volunteer_attendance(vol_id,attendance_date,status,marked_by) VALUES(?,CURDATE(),?,?)',[volIds[1],'Present',staffId]);
      console.log('Demo camps, families, beds, inventory, volunteers and activity records created.');
    }
  }catch(e){console.error('Database connection/bootstrap failed:',e.message);}
  const port=Number(process.env.PORT||3000);app.listen(port,()=>console.log(`Cyclone Relief Camp running on port ${port}`));
}
bootstrap();
