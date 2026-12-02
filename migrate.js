const fs = require('fs');

const BOARDS = [
    { channelId: "1493185260609863892", messageId: "1568485267042603048", start: 1 },
    { channelId: "1507755590460379277", messageId: "1568485362303504494", start: 11 },
    { channelId: "1513188639683907674", messageId: "1568485399460839444", start: 21 },
    { channelId: "1568289610189250611", messageId: "1568485444696543275", start: 31 },
    { channelId: "1568289633190551662", messageId: "1568485472567697519", start: 41 },
    { channelId: "1568289664048308404", messageId: "1568485528888803388", start: 51 },
    { channelId: "1568289695765369012", messageId: "1568485560727642153", start: 61 }
];

const emptyRank = () => ({
    userId: null, robloxUsername: null, stageText: null, imageURL: null,
    region: null, country: null, status: 'Challengeable', wins: '0', losses: '0',
    loaExpiresAt: null, cdExpiresAt: null
});

try {
    // Read your CURRENT leaderboardData.json
    const oldData = JSON.parse(fs.readFileSync('./leaderboardData.json', 'utf8'));
    
    const masterRanks = Array.from({ length: 70 }, () => emptyRank());

    for (const board of BOARDS) {
        const oldBoard = oldData[board.channelId];
        if (oldBoard && oldBoard.ranks) {
            const offset = board.start - 1;
            for (let i = 0; i < 10; i++) {
                if (oldBoard.ranks[i]) {
                    const r = oldBoard.ranks[i];
                    masterRanks[offset + i] = {
                        userId: r.userId || null,
                        robloxUsername: r.robloxUsername || null,
                        stageText: r.stageText || null,
                        imageURL: r.imageURL || null,
                        region: r.region || null,
                        country: r.country || null,
                        status: r.status || 'Challengeable',
                        wins: r.wins || '0',
                        losses: r.losses || '0',
                        loaExpiresAt: r.loaExpiresAt || null,
                        cdExpiresAt: r.cdExpiresAt || null
                    };
                }
            }
        }
    }

    const newData = {
        ranks: masterRanks,
        boards: BOARDS
    };

    fs.writeFileSync('./masterLeaderboardData.json', JSON.stringify(newData, null, 2));
    console.log('✅ Successfully extracted the 7 boards and merged them into masterLeaderboardData.json!');

} catch (err) {
    console.error('❌ Migration failed:', err);
}