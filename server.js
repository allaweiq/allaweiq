require('dotenv').config();
const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 5000;

// Middleware
app.use(cors());
app.use(express.json());

// Serve static files from React build
app.use(express.static(path.join(__dirname, 'client/build')));

// MongoDB Connection
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/restaurant-management';
mongoose.connect(MONGODB_URI, {
    useNewUrlParser: true,
    useUnifiedTopology: true
}).then(() => {
    console.log('✅ تم الاتصال بقاعدة البيانات بنجاح');
    console.log('✅ Database connected successfully');
}).catch((err) => {
    console.error('❌ خطأ في الاتصال بقاعدة البيانات:', err.message);
});

// Guest Schema
const guestSchema = new mongoose.Schema({
    name: { type: String, required: true },
    phone: { type: String, required: true, unique: true },
    username: { type: String, required: true, unique: true },
    password: { type: String, required: true },
    birthDate: { type: Date },
    email: String,
    notes: String,
    isVerified: { type: Boolean, default: false }, // حالة التحقق
    verificationCode: String, // كود التحقق
    isApprovedByAdmin: { type: Boolean, default: false }, // موافقة الأدمن
    createdAt: { type: Date, default: Date.now }
});

const Guest = mongoose.model('Guest', guestSchema);

// Reservation Schema
const reservationSchema = new mongoose.Schema({
    guestId: { type: mongoose.Schema.Types.ObjectId, ref: 'Guest' },
    name: { type: String, required: true },
    phone: { type: String, required: true },
    username: String,
    date: { type: Date, required: true },
    time: { type: String, required: true },
    numberOfGuests: { type: Number, required: true },
    notes: String,
    status: { type: String, default: 'قيد الانتظار | Pending' },
    createdAt: { type: Date, default: Date.now }
});

const Reservation = mongoose.model('Reservation', reservationSchema);

// =========================
// API Routes
// =========================

// Customer Login
app.post('/api/auth/login', async (req, res) => {
    try {
        const { phone, password } = req.body;

        // Find guest by phone
        const guest = await Guest.findOne({ phone });
        if (!guest) {
            return res.status(401).json({ 
                message: 'رقم الهاتف أو كلمة المرور غير صحيحة | Incorrect phone or password' 
            });
        }

        // Check if account is verified
        if (!guest.isVerified) {
            return res.status(403).json({ 
                message: '⏳ يجب تفعيل حسابك أولاً | Please verify your account first' 
            });
        }

        // Check password
        const isMatch = await bcrypt.compare(password, guest.password);
        if (!isMatch) {
            return res.status(401).json({ 
                message: 'رقم الهاتف أو كلمة المرور غير صحيحة | Incorrect phone or password' 
            });
        }

        // Generate JWT token
        const token = jwt.sign(
            { id: guest._id, username: guest.username },
            'your-secret-key-here-change-in-production',
            { expiresIn: '7d' }
        );

        res.json({
            message: 'تم تسجيل الدخول بنجاح | Login successful',
            token,
            guest: {
                id: guest._id,
                name: guest.name,
                phone: guest.phone,
                username: guest.username,
                birthDate: guest.birthDate
            }
        });
    } catch (error) {
        console.error('Login error:', error);
        res.status(500).json({ message: 'خطأ في الخادم | Server error' });
    }
});

// Customer Registration
app.post('/api/guests', async (req, res) => {
    try {
        const { name, phone, username, password, birthDate, email } = req.body;

        // Check if phone already exists
        const existingPhone = await Guest.findOne({ phone });
        if (existingPhone) {
            return res.status(400).json({ 
                message: 'رقم الهاتف مسجل بالفعل | Phone number already registered' 
            });
        }

        // Check if username already exists
        const existingUsername = await Guest.findOne({ username });
        if (existingUsername) {
            return res.status(400).json({ 
                message: 'اسم المستخدم مسجل بالفعل | Username already taken' 
            });
        }

        // Hash password
        const hashedPassword = await bcrypt.hash(password, 10);

        // Generate verification code (6 digits)
        const verificationCode = Math.floor(100000 + Math.random() * 900000).toString();

        // Create new guest (pending verification)
        const newGuest = new Guest({
            name,
            phone,
            username,
            password: hashedPassword,
            email: email || '',
            birthDate: birthDate ? new Date(birthDate) : null,
            isVerified: false,
            verificationCode,
            isApprovedByAdmin: false
        });

        await newGuest.save();

        // هنا يمكن إرسال كود التحقق عبر SMS أو Email
        console.log(`📱 كود التحقق للعميل ${name}: ${verificationCode}`);
        console.log(`📧 يمكن إرساله إلى: ${phone} أو ${email}`);

        res.status(201).json({
            message: 'تم التسجيل! تحقق من الكود | Registration successful! Check your code',
            guest: {
                id: newGuest._id,
                name: newGuest.name,
                phone: newGuest.phone,
                username: newGuest.username,
                isApprovedByAdmin: false
            },
            verificationCode // للتطوير - سيُرسل عبر SMS/WhatsApp في الإنتاج
        });
    } catch (error) {
        console.error('Registration error:', error);
        res.status(500).json({ message: 'خطأ في الخادم | Server error' });
    }
});

// Get all guests (for admin)
app.get('/api/guests', async (req, res) => {
    try {
        const guests = await Guest.find().sort({ createdAt: -1 });
        res.json(guests);
    } catch (error) {
        console.error('Error fetching guests:', error);
        res.status(500).json({ message: 'خطأ في جلب البيانات | Error fetching data' });
    }
});

// Verify Guest Code
app.post('/api/guests/verify', async (req, res) => {
    try {
        const { guestId, verificationCode } = req.body;

        const guest = await Guest.findById(guestId);
        if (!guest) {
            return res.status(404).json({ message: 'العميل غير موجود | Guest not found' });
        }

        if (guest.verificationCode !== verificationCode) {
            return res.status(400).json({ message: 'كود خاطئ | Invalid code' });
        }

        // تفعيل الحساب
        guest.isVerified = true;
        guest.isApprovedByAdmin = true;
        guest.verificationCode = undefined; // حذف الكود بعد التحقق
        await guest.save();

        res.json({
            message: 'تم التحقق بنجاح | Verification successful',
            guest: {
                id: guest._id,
                name: guest.name,
                phone: guest.phone,
                username: guest.username
            }
        });
    } catch (error) {
        console.error('Verification error:', error);
        res.status(500).json({ message: 'خطأ في الخادم | Server error' });
    }
});

// Resend Verification Code
app.post('/api/guests/resend-code', async (req, res) => {
    try {
        const { guestId } = req.body;

        const guest = await Guest.findById(guestId);
        if (!guest) {
            return res.status(404).json({ message: 'العميل غير موجود | Guest not found' });
        }

        // إنشاء كود جديد
        const verificationCode = Math.floor(100000 + Math.random() * 900000).toString();
        guest.verificationCode = verificationCode;
        await guest.save();

        // هنا يمكن إرسال الكود عبر SMS أو Email
        console.log(`📱 كود التحقق الجديد للعميل ${guest.name}: ${verificationCode}`);

        res.json({
            message: 'تم إرسال الكود مجدداً | Code resent successfully'
        });
    } catch (error) {
        console.error('Resend code error:', error);
        res.status(500).json({ message: 'خطأ في الخادم | Server error' });
    }
});

// Create Reservation
app.post('/api/reservations', async (req, res) => {
    try {
        const { name, phone, username, date, time, numberOfGuests, notes } = req.body;

        const newReservation = new Reservation({
            name,
            phone,
            username,
            date: new Date(date),
            time,
            numberOfGuests,
            notes
        });

        await newReservation.save();

        res.status(201).json({
            message: 'تم الحجز بنجاح! | Reservation successful!',
            reservation: newReservation
        });
    } catch (error) {
        console.error('Reservation error:', error);
        res.status(500).json({ message: 'خطأ في الحجز | Reservation error' });
    }
});

// Get all reservations (for admin)
app.get('/api/reservations', async (req, res) => {
    try {
        const reservations = await Reservation.find()
            .populate('guestId')
            .sort({ date: -1 });
        res.json(reservations);
    } catch (error) {
        console.error('Error fetching reservations:', error);
        res.status(500).json({ message: 'خطأ في جلب البيانات | Error fetching data' });
    }
});

// Admin Login (simple)
app.post('/api/admin/login', async (req, res) => {
    const { username, password } = req.body;

    if (username === 'admin' && password === 'admin123') {
        const token = jwt.sign(
            { id: 'admin', username: 'admin', role: 'admin' },
            'your-secret-key-here-change-in-production',
            { expiresIn: '7d' }
        );

        res.json({
            message: 'تم تسجيل الدخول بنجاح | Login successful',
            token,
            user: { username: 'admin', role: 'admin' }
        });
    } else {
        res.status(401).json({ message: 'بيانات غير صحيحة | Invalid credentials' });
    }
});

// Admin: Approve Guest Account
app.put('/api/guests/:id/approve', async (req, res) => {
    try {
        const guest = await Guest.findById(req.params.id);
        if (!guest) {
            return res.status(404).json({ message: 'العميل غير موجود | Guest not found' });
        }

        guest.isApprovedByAdmin = true;
        await guest.save();

        res.json({
            message: 'تم تفعيل الحساب بنجاح | Account activated successfully',
            guest
        });
    } catch (error) {
        console.error('Error approving guest:', error);
        res.status(500).json({ message: 'خطأ في الخادم | Server error' });
    }
});

// Admin: Reject/Delete Guest Account
app.delete('/api/guests/:id', async (req, res) => {
    try {
        await Guest.findByIdAndDelete(req.params.id);
        res.json({ message: 'تم حذف الحساب | Account deleted' });
    } catch (error) {
        console.error('Error deleting guest:', error);
        res.status(500).json({ message: 'خطأ في الخادم | Server error' });
    }
});

// Serve React app for all other routes (must be last)
app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, 'client/build', 'index.html'));
});

// Start Server
app.listen(PORT, () => {
    console.log(`🚀 السيرفر يعمل على المنفذ ${PORT}`);
    console.log(`🚀 Server running on port ${PORT}`);
});
    console.log(`🚀 Server running on port ${PORT}`);
    console.log(`📱 Frontend: http://localhost:3000`);
    console.log(`⚙️  Backend: http://localhost:${PORT}`);
});
