const fs = require('fs');

const oldData = JSON.parse(fs.readFileSync('./old_data.json', 'utf8'));
let currentData = {};

try {
    currentData = JSON.parse(fs.readFileSync('./leaderboardData.json', 'utf8'));
} catch (err) {
    console.log('No existing leaderboardData.json found, starting fresh.');
}

// Merge: old data overwrites existing channel entries
const merged = { ...currentData, ...oldData };

fs.writeFileSync('./leaderboardData.json', JSON.stringify(merged, null, 2));
console.log(`✅ Merged ${Object.keys(oldData).length} channels. Total channels now: ${Object.keys(merged).length}`);