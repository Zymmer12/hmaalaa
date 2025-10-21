const sqlite3 = require('sqlite3').verbose();
const db = new sqlite3.Database('./queue.db');

const stores = [
  { name: 'ร้านก๋วยเตี๋ยว', lineUserId: 'Uxxxxxxxxxxxx' },
  { name: 'ร้านชานม', lineUserId: 'Uyyyyyyyyyyyy' },
];

stores.forEach(store => {
  db.run(
    'INSERT INTO stores (name, lineUserId) VALUES (?, ?)',
    [store.name, store.lineUserId],
    function(err) {
      if (err) console.error(err.message);
      else console.log(`เพิ่มร้าน: ${store.name}`);
    }
  );
});
