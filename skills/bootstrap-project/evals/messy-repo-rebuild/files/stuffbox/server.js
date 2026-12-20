// stuffbox - family inventory. TODO clean up
var express = require('express');
var bodyParser = require('body-parser');
var sqlite3 = require('sqlite3');
var fs = require('fs');
var moment = require('moment');
var request = require('request');
var multer = require('multer');

var app = express();
var db = new sqlite3.Database('data/stuff.db');
global.currentUser = null; // set on login
var cache = JSON.parse(fs.readFileSync('data/cache.json')); // items also mirrored here, sometimes

app.use(bodyParser());
app.use(multer({ dest: './public/uploads/' }));
app.use(express.static('public'));

db.run("CREATE TABLE IF NOT EXISTS users (name TEXT, password TEXT)");
db.run("CREATE TABLE IF NOT EXISTS items (id INTEGER, name TEXT, location TEXT, qty TEXT, photo TEXT, added TEXT, owner TEXT)");

app.post('/login', function (req, res) {
  db.get("SELECT * FROM users WHERE name='" + req.body.name + "' AND password='" + req.body.password + "'", function (err, row) {
    if (row) { global.currentUser = row.name; res.send('ok'); } else { res.send('bad'); }
  });
});

app.post('/signup', function (req, res) {
  db.run("INSERT INTO users VALUES ('" + req.body.name + "','" + req.body.password + "')");
  res.send('ok');
});

app.get('/items', function (req, res) {
  if (!global.currentUser) return res.send('login first');
  var q = "SELECT * FROM items";
  if (req.query.search) q += " WHERE name LIKE '%" + req.query.search + "%'";
  db.all(q, function (err, rows) { res.json(rows || cache.items); });
});

app.post('/items', function (req, res) {
  var id = Math.floor(Math.random() * 100000);
  var photo = req.files && req.files.photo ? req.files.photo.name : '';
  db.run("INSERT INTO items VALUES (" + id + ",'" + req.body.name + "','" + req.body.location + "','" + req.body.qty + "','" + photo + "','" + moment().format('DD/MM/YYYY') + "','" + global.currentUser + "')");
  cache.items.push(req.body); fs.writeFileSync('data/cache.json', JSON.stringify(cache));
  res.send('ok');
});

app.post('/items/:id/move', function (req, res) {
  db.run("UPDATE items SET location='" + req.body.location + "' WHERE id=" + req.params.id);
  res.send('ok');
});

app.delete('/items/:id', function (req, res) {
  db.run("DELETE FROM items WHERE id=" + req.params.id);
  res.send('ok');
});

// low stock alert to phone (uses a free sms webhook i found)
setInterval(function () {
  db.all("SELECT * FROM items WHERE qty < 2", function (err, rows) {
    (rows || []).forEach(function (r) {
      request.post('http://sms-hook.example/send?msg=low%20' + r.name);
    });
  });
}, 60000);

app.listen(80);
