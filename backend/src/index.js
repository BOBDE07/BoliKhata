import 'dotenv/config';
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import cors from 'cors' 
import connectDB from './db/db.js';
import { seedDatabase } from './db/seed.js';
import khataRouter from './routes/khata.route.js' ;


const app = express() ;

// Middleware Configuration
app.use(express.json({ limit: '10kb' })); // Limit JSON body size
app.use(express.urlencoded({ extended: true })); // Parse URL-encoded bodies
app.use(express.static('public')); // Serve static files
app.use(cors({ origin: '*' })); // Enable CORS for all origins (adjust in production)

// Route Imports
app.use('/api', khataRouter);

const PORT = process.env.PORT || 3000;
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Health check for API verification
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    aiConfigured: Boolean(process.env.GEMINI_API_KEY),
  });
});

// Serve built React frontend in Docker / production
const publicDir = path.join(__dirname, '../public');
app.use(express.static(publicDir));

// Express 5 safe SPA fallback (ignores /api routes)
app.use((req, res, next) => {
  if (req.path.startsWith('/api')) return next();
  res.sendFile(path.join(publicDir, 'index.html'));
});

connectDB()
  .then(async () => {
    await seedDatabase() ;
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`Server is running on port: ${PORT}`);
    });
  })
  .catch((error) => {
    console.error('MongoDB connection failed:', error);
    process.exit(1);
  });



/*import 'dotenv/config' ; 
import app from './app.js';
import connectDB from './db/db.js';

const PORT = process.env.PORT || 5001 ;

app.get('/', (req, res ) => {
    res.send('Backend is running.')
})

connectDB()
.then(()=>{
    app.listen(PORT, () => {
        console.log(`Sever is running on port: ${PORT}`)
    })
})
.catch((error)=>{
    console.log('Mongodb connection failed: ', error)
})*/