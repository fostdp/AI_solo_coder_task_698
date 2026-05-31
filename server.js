const express = require('express');
const Database = require('better-sqlite3');
const path = require('path');
const AncientSiegePhysics = require('./weapon-physics');

const app = express();
const PORT = 3000;
const trebuchet = AncientSiegePhysics.WeaponFactory.create('回回炮');

app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));

app.use((req, res, next) => {
  console.log(`${new Date().toISOString()} ${req.method} ${req.url}`);
  next();
});

const db = new Database(path.join(__dirname, 'trebuchet.db'));
db.pragma('journal_mode = WAL');

process.on('uncaughtException', (err) => {
  console.error('未捕获的异常:', err);
});

process.on('unhandledRejection', (err) => {
  console.error('未处理的Promise拒绝:', err);
});

db.exec(`
  CREATE TABLE IF NOT EXISTS weapon_params (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    counterweight REAL NOT NULL,
    launch_angle REAL NOT NULL,
    arm_length REAL NOT NULL,
    sling_length REAL NOT NULL,
    stone_mass REAL NOT NULL,
    release_speed REAL DEFAULT 1.0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS ballistic_snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    weapon_params_id INTEGER NOT NULL,
    launch_vx REAL NOT NULL,
    launch_vy REAL NOT NULL,
    kinetic_energy REAL NOT NULL,
    max_height REAL NOT NULL,
    range_distance REAL NOT NULL,
    flight_time REAL NOT NULL,
    hit_score INTEGER NOT NULL,
    hit_zone TEXT,
    trajectory TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (weapon_params_id) REFERENCES weapon_params(id)
  );

  CREATE TABLE IF NOT EXISTS ancient_weapons (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    type TEXT NOT NULL,
    description TEXT,
    origin TEXT,
    era TEXT,
    counterweight REAL,
    default_launch_angle REAL,
    default_arm_length REAL,
    default_stone_mass REAL,
    max_range REAL,
    historical_notes TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
`);

const ancientWeapons = [
  { name: '襄阳回回炮', type: 'trebuchet', description: '元军攻打襄阳时使用的重型配重式投石机', origin: '中国', era: '13世纪', counterweight: 3000, default_launch_angle: 45, default_arm_length: 6, default_stone_mass: 150, max_range: 120, historical_notes: '由波斯工匠阿老瓦丁和亦思马因建造' },
  { name: '西域抛石机', type: 'trebuchet', description: '来自西域的先进攻城武器', origin: '西域', era: '12世纪', counterweight: 2000, default_launch_angle: 42, default_arm_length: 5, default_stone_mass: 100, max_range: 90, historical_notes: '传入中原后被称为回回炮' },
  { name: '襄阳炮', type: 'trebuchet', description: '宋军仿制的中型投石机', origin: '中国', era: '13世纪', counterweight: 1500, default_launch_angle: 40, default_arm_length: 4, default_stone_mass: 80, max_range: 70, historical_notes: '用于防御蒙古军围攻' },
  { name: '人力抛石机', type: 'catapult', description: '依靠人力拉动的早期投石机', origin: '中国', era: '春秋战国', counterweight: 0, default_launch_angle: 38, default_arm_length: 3, default_stone_mass: 20, max_range: 40, historical_notes: '《墨子》中有记载' },
  { name: '床子弩', type: 'ballista', description: '大型床弩，可发射巨箭', origin: '中国', era: '11世纪', counterweight: 0, default_launch_angle: 30, default_arm_length: 2, default_stone_mass: 10, max_range: 150, historical_notes: '澶渊之战中射杀辽军主将萧挞览' }
];

ancientWeapons.forEach(weapon => {
  try {
    db.prepare(`
      INSERT OR IGNORE INTO ancient_weapons
      (name, type, description, origin, era, counterweight, default_launch_angle, default_arm_length, default_stone_mass, max_range, historical_notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      weapon.name, weapon.type, weapon.description, weapon.origin, weapon.era,
      weapon.counterweight, weapon.default_launch_angle, weapon.default_arm_length,
      weapon.default_stone_mass, weapon.max_range, weapon.historical_notes
    );
  } catch (e) {
    console.log('兵器预设已存在:', weapon.name);
  }
});

app.post('/api/weapon-params', (req, res) => {
  try {
    const { counterweight, launch_angle, arm_length, sling_length, stone_mass, release_speed } = req.body;
    const releaseSpeed = release_speed || 1.0;
    console.log('保存兵器参数:', { counterweight, launch_angle, arm_length, stone_mass, releaseSpeed });
    const stmt = db.prepare(
      'INSERT INTO weapon_params (counterweight, launch_angle, arm_length, sling_length, stone_mass, release_speed) VALUES (?, ?, ?, ?, ?, ?)'
    );
    const result = stmt.run(counterweight, launch_angle, arm_length, sling_length, stone_mass, releaseSpeed);
    res.json({ id: result.lastInsertRowid });
  } catch (err) {
    console.error('保存兵器参数失败:', err);
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/weapon-params', (req, res) => {
  try {
    const rows = db.prepare('SELECT * FROM weapon_params ORDER BY created_at DESC LIMIT 50').all();
    res.json(rows);
  } catch (err) {
    console.error('查询兵器参数失败:', err);
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/weapon-params/:id', (req, res) => {
  try {
    const row = db.prepare('SELECT * FROM weapon_params WHERE id = ?').get(req.params.id);
    if (!row) return res.status(404).json({ error: 'Not found' });
    res.json(row);
  } catch (err) {
    console.error('查询兵器参数详情失败:', err);
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/ballistic-snapshots', (req, res) => {
  try {
    const {
      weapon_params_id, launch_vx, launch_vy, kinetic_energy, max_height,
      range_distance, flight_time, hit_score, hit_zone, trajectory
    } = req.body;
    console.log('保存弹道快照:', { weapon_params_id, hit_score, hit_zone, range_distance, kinetic_energy });
    const stmt = db.prepare(
      `INSERT INTO ballistic_snapshots
       (weapon_params_id, launch_vx, launch_vy, kinetic_energy, max_height, range_distance, flight_time, hit_score, hit_zone, trajectory)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const result = stmt.run(
      weapon_params_id, launch_vx, launch_vy, kinetic_energy, max_height,
      range_distance, flight_time, hit_score, hit_zone, trajectory
    );
    res.json({ id: result.lastInsertRowid });
  } catch (err) {
    console.error('保存弹道快照失败:', err);
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/ballistic-snapshots', (req, res) => {
  try {
    const rows = db.prepare(
      `SELECT b.*, w.counterweight, w.launch_angle, w.arm_length, w.sling_length, w.stone_mass, w.release_speed
       FROM ballistic_snapshots b
       LEFT JOIN weapon_params w ON b.weapon_params_id = w.id
       ORDER BY b.created_at DESC LIMIT 50`
    ).all();
    res.json(rows);
  } catch (err) {
    console.error('查询弹道快照失败:', err);
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/ballistic-snapshots/:id', (req, res) => {
  try {
    const row = db.prepare(
      `SELECT b.*, w.counterweight, w.launch_angle, w.arm_length, w.sling_length, w.stone_mass, w.release_speed
       FROM ballistic_snapshots b
       LEFT JOIN weapon_params w ON b.weapon_params_id = w.id
       WHERE b.id = ?`
    ).get(req.params.id);
    if (!row) return res.status(404).json({ error: 'Not found' });
    res.json(row);
  } catch (err) {
    console.error('查询弹道快照详情失败:', err);
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/leaderboard', (req, res) => {
  try {
    const rows = db.prepare(
      `SELECT b.hit_score, b.hit_zone, b.range_distance, b.max_height, b.kinetic_energy, b.created_at,
              w.counterweight, w.launch_angle, w.release_speed
       FROM ballistic_snapshots b
       LEFT JOIN weapon_params w ON b.weapon_params_id = w.id
       WHERE b.hit_score > 0
       ORDER BY b.hit_score DESC LIMIT 10`
    ).all();
    res.json(rows);
  } catch (err) {
    console.error('查询排行榜失败:', err);
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/analyze-power', (req, res) => {
  try {
    const params = {
      counterweight: parseFloat(req.body.counterweight),
      launchAngle: parseFloat(req.body.launch_angle),
      stoneMass: parseFloat(req.body.stone_mass),
      armLength: parseFloat(req.body.arm_length),
      releaseSpeed: parseFloat(req.body.release_speed || 1.0),
      windForce: parseFloat(req.body.wind_force || 0)
    };
    const analysis = trebuchet.analyzePower(params);
    res.json(analysis);
  } catch (err) {
    console.error('威力分析失败:', err);
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/weapon-types', (req, res) => {
  res.json({
    types: [
      { id: 'trebuchet', name: '回回炮', description: '配重式投石机，威力巨大' },
      { id: 'catapult', name: '投石机', description: '扭力式投石机，射速较快' },
      { id: 'ballista', name: '弩炮', description: '弹射式弩炮，精度高' }
    ]
  });
});

app.get('/api/ancient-weapons', (req, res) => {
  try {
    const rows = db.prepare('SELECT * FROM ancient_weapons ORDER BY max_range DESC').all();
    res.json(rows);
  } catch (err) {
    console.error('查询古代兵器失败:', err);
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/ancient-weapons/:id', (req, res) => {
  try {
    const row = db.prepare('SELECT * FROM ancient_weapons WHERE id = ?').get(req.params.id);
    if (!row) return res.status(404).json({ error: 'Not found' });
    res.json(row);
  } catch (err) {
    console.error('查询古代兵器详情失败:', err);
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/range-curve', (req, res) => {
  try {
    const { baseParams, angleFrom = 20, angleTo = 70, angleStep = 2 } = req.body;
    const weapon = AncientSiegePhysics.WeaponFactory.create(baseParams.type || 'trebuchet');
    const curveData = [];
    
    for (let angle = angleFrom; angle <= angleTo; angle += angleStep) {
      const params = {
        counterweight: baseParams.counterweight,
        stoneMass: baseParams.stoneMass,
        armLength: baseParams.armLength,
        releaseSpeed: baseParams.releaseSpeed || 1.0,
        windForce: baseParams.windForce || 0,
        launchAngle: angle
      };
      const result = weapon.analyzePower(params);
      curveData.push({
        angle,
        range: result.rangeDistance,
        maxHeight: result.maxHeight,
        kineticEnergy: result.kineticEnergy,
        flightTime: result.flightTime
      });
    }
    
    const maxRange = Math.max(...curveData.map(d => d.range));
    const optimalAngle = curveData.find(d => d.range === maxRange)?.angle || 45;
    
    res.json({
      curve: curveData,
      maxRange,
      optimalAngle,
      baseParams
    });
  } catch (err) {
    console.error('生成射程曲线失败:', err);
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/power-analysis', (req, res) => {
  try {
    const { params } = req.body;
    const weapon = AncientSiegePhysics.WeaponFactory.create(params.type || 'trebuchet');
    const result = weapon.analyzePower(params);
    
    const powerMetrics = {
      ...result,
      damagePotential: Math.round(result.kineticEnergy / 1000),
      destructiveClass: result.kineticEnergy >= 30000 ? '毁灭性' :
                       result.kineticEnergy >= 20000 ? '重型' :
                       result.kineticEnergy >= 10000 ? '中型' : '轻型',
      effectiveness: {
        againstInfantry: result.kineticEnergy >= 5000 ? '高' : '中',
        againstWalls: result.kineticEnergy >= 15000 ? '高' : result.kineticEnergy >= 8000 ? '中' : '低',
        againstGates: result.kineticEnergy >= 20000 ? '高' : result.kineticEnergy >= 12000 ? '中' : '低'
      }
    };
    
    res.json(powerMetrics);
  } catch (err) {
    console.error('威力分析失败:', err);
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/compare-weapons', (req, res) => {
  try {
    const { weaponType, params } = req.body;
    const weapon = AncientSiegePhysics.WeaponFactory.create(weaponType);
    const result = weapon.analyzePower(params);
    res.json({
      weaponType,
      ...result
    });
  } catch (err) {
    console.error('兵器对比失败:', err);
    res.status(500).json({ error: err.message });
  }
});

app.use((err, req, res, next) => {
  console.error('服务器错误:', err);
  res.status(500).json({ error: 'Internal Server Error' });
});

app.listen(PORT, () => {
  console.log(`回回炮模拟服务器运行于 http://localhost:${PORT}`);
  console.log('古代攻城武器物理框架已加载');
});
