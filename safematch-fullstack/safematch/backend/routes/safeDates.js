const router = require("express").Router();
const { pool } = require("../config/db");
const { authenticate } = require("../middleware/auth");

const VENUES = [
  { id: "cafe_paradigm",  name: "Café Paradigm",  area: "Koramangala", rating: 4.8, price: 19900, perks: "Reserved corner table · Staff check-in · Emergency plan" },
  { id: "the_arthouse",   name: "The Arthouse",   area: "Indiranagar",  rating: 4.9, price: 24900, perks: "Art gallery walk · Guided host · Private seating" },
  { id: "bloom_garden",   name: "Bloom Garden",   area: "HSR Layout",   rating: 4.7, price: 14900, perks: "Open park · Designated meet point · Staff on call" },
];

router.get("/venues", authenticate, async (req, res) => {
  res.json(VENUES);
});

router.get("/bookings", authenticate, async (req, res) => {
  const { rows } = await pool.query(
    "SELECT * FROM safedate_bookings WHERE user_id = $1 ORDER BY booked_at DESC",
    [req.user.id]
  );
  res.json(rows.map(b => ({ ...b, venue: VENUES.find(v => v.id === b.venue_id) })));
});

module.exports = router;
