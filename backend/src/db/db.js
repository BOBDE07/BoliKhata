import mongoose from 'mongoose';

const connectDB = async (retries = 5) => {
  const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/bolikhata';

  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const db = await mongoose.connect(uri);
      console.log(`MongoDB connected: ${db.connection.host}/${db.connection.name}`);
      return db;
    } catch (error) {
      console.error(`MongoDB connection attempt ${attempt}/${retries} failed:`, error.message);
      if (attempt === retries) {
        process.exit(1);
      }
      await new Promise((res) => setTimeout(res, 2000));
    }
  }
};

export default connectDB;





/*import mongoose from 'mongoose' ; 

const connectDB = async function() {
    try {
        const db = await mongoose.connect(process.env.MONGODB_URI) ;
        console.log(db) ;
        console.log(`MongoDB connected successfully.`)
    } catch (error) {
        console.log('MongoDB disconnected.') ; 
        process.exit(1) ;
    }
}

export default connectDB ;*/