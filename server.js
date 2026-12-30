const express = require('express');
const http = require('http');
const https = require('https');
const { Server } = require('socket.io');
const fs = require('fs');
const path = require('path');
const cors = require('cors');

// 🛡️ حماية السيرفر من الانهيار المفاجئ واستمرار العمل بأقصى كفاءة دون فصل
process.on('uncaughtException', (err) => {
  console.error('⚠️ خطأ غير متوقع تم احتواؤه لمنع توقف السيرفر:', err.message);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('⚠️ رفض وعد غير معالج تم احتواؤه بنجاح:', reason);
});

const app = express();
app.use(cors());
app.use(express.json({ limit: '20mb' }));

const server = http.createServer(app);

const io = new Server(server, {
  cors: { origin: "*" },
  pingTimeout: 60000,
  pingInterval: 25000,
  upgradeTimeout: 30000,
  maxHttpBufferSize: 1e8
});

// ==================== 🚀 مسار جذري لمنع خطأ 502 والاستجابة للمنصة ==================== //

app.get('/', (req, res) => {
  res.send('🚀 Shawarma Lab Server is Running Successfully!');
});

// ==================== 📁 مسارات حفظ البيانات ==================== //

// استخدم مسار الـ Railway Volume عند ضبط DATA_DIR، أو /data تلقائياً إذا كان موجوداً.
const legacyDataDir = path.join(__dirname, 'data');
const dataDir = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : (fs.existsSync('/data') ? '/data' : legacyDataDir);

if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
  console.log('📁 تم إنشاء مجلد البيانات بنجاح:', dataDir);
}

// نقل البيانات القديمة إلى الـ Volume مرة واحدة فقط، دون استبدال أي ملف موجود فيه.
if (path.resolve(dataDir) !== path.resolve(legacyDataDir)) {
  for (const fileName of [
    'menu.json',
    'invoices.json',
    'cancelled_orders.json',
    'employees.json',
    'advances.json',
    'leaves.json',
    'ratings.json',
    'daily_reports.json',
    'kitchen_orders.json',
    'active_orders.json',
    'deleted_order_ids.json',
    'register_state.json'
  ]) {
    const oldFile = path.join(legacyDataDir, fileName);
    const newFile = path.join(dataDir, fileName);
    if (fs.existsSync(oldFile) && !fs.existsSync(newFile)) {
      try {
        fs.copyFileSync(oldFile, newFile, fs.constants.COPYFILE_EXCL);
        console.log(`📦 تم نقل بيانات ${fileName} القديمة إلى مجلد التخزين الدائم`);
      } catch (error) {
        console.error(`⚠️ تعذر نقل ${fileName} إلى مجلد التخزين الدائم:`, error.message);
      }
    }
  }
}

console.log('📁 مسار تخزين البيانات الفعلي:', dataDir);

const menuFile = path.join(dataDir, 'menu.json');
const invoicesFile = path.join(dataDir, 'invoices.json');
const cancelledFile = path.join(dataDir, 'cancelled_orders.json');
const employeesFile = path.join(dataDir, 'employees.json');
const advancesFile = path.join(dataDir, 'advances.json');
const leavesFile = path.join(dataDir, 'leaves.json'); // 🌟 ملف الإجازات الجديد
const ratingsFile = path.join(dataDir, 'ratings.json');
const reportsFile = path.join(dataDir, 'daily_reports.json');
const kitchenOrdersFile = path.join(dataDir, 'kitchen_orders.json');
const activeOrdersFile = path.join(dataDir, 'active_orders.json'); // 🌟 ملف تخزين الطلبات النشطة لحمايتها من انقطاع الكهرباء
const deletedIdsFile = path.join(dataDir, 'deleted_order_ids.json');
const registerStateFile = path.join(dataDir, 'register_state.json');

// ==================== 🕒 دالة التوقيت المحلي الدقيق لحظة وصوله للسيرفر ==================== //
const getLocalDateTimeString = () => {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  const hours = String(now.getHours()).padStart(2, '0');
  const minutes = String(now.getMinutes()).padStart(2, '0');
  const seconds = String(now.getSeconds()).padStart(2, '0');
  return `${year}-${month}-${day} ${hours}:${minutes}:${seconds}`;
};

// ==================== 💱 سعر الصرف ==================== //

let currentExchangeRate = 15000.0;

const fetchExchangeRateFromServer = () => {
  const req = https.get('https://liranews.info/api/public/v1/price/usdsypd', {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      'Accept': 'application/json, text/plain, */*'
    }
  }, (res) => {
    let data = '';

    res.on('data', (chunk) => {
      data += chunk;
    });

    res.on('end', () => {
      try {
        if (data.trim().startsWith('<') || res.statusCode !== 200) {
          console.error('⚠️ الرابط أرجع HTML أو خطأ');
          return;
        }

        const parsedData = JSON.parse(data);

        const liveRate = parseFloat(
          parsedData?.usdsypd?.sell ||
          parsedData?.usdsypd?.value ||
          parsedData?.sell ||
          parsedData?.value ||
          parsedData?.price ||
          parsedData?.data?.sell
        );

        if (!isNaN(liveRate) && liveRate > 0) {
          currentExchangeRate = liveRate;

          console.log(
            '💱 تم تحديث سعر الصرف:',
            currentExchangeRate
          );

          io.emit('exchange_rate_updated', {
            exchangeRate: currentExchangeRate
          });
        }
      } catch (e) {
        console.error('⚠️ خطأ في تحليل سعر الصرف:', e.message);
      }
    });
  });

  req.setTimeout(10000, () => {
    req.destroy();
    console.warn('⚠️ انتهت مهلة جلب سعر الصرف، الاحتفاظ بالسعر الحالي:', currentExchangeRate);
  });

  req.on('error', (err) => {
    console.error(
      '⚠️ تعذر جلب سعر الصرف، الاحتفاظ بالسعر الحالي:',
      currentExchangeRate
    );
  });
};

fetchExchangeRateFromServer();
setInterval(fetchExchangeRateFromServer, 15 * 60 * 1000);

// ==================== 📂 قراءة وكتابة JSON ==================== //

const readJsonFile = (filePath) => {
  try {
    if (fs.existsSync(filePath)) {
      const data = fs.readFileSync(filePath, 'utf8');

      if (data.trim() === '') return [];

      const parsed = JSON.parse(data);

      if (Array.isArray(parsed)) return parsed;

      if (parsed && typeof parsed === 'object') {
        return [parsed];
      }
    }
  } catch (e) {
    console.error(
      '❌ خطأ في قراءة الملف:',
      filePath,
      e.message
    );
  }

  return [];
};

const writeJsonFile = (filePath, data) => {
  const tempFile = `${filePath}.${process.pid}.${Date.now()}.tmp`;

  try {
    if (data === undefined) {
      console.warn(
        '⚠️ محاولة كتابة بيانات undefined:',
        filePath
      );
      return false;
    }

    const jsonData = typeof data === 'string'
      ? data
      : JSON.stringify(data, null, 2);

    if (jsonData === undefined) {
      return false;
    }

    fs.writeFileSync(tempFile, jsonData, 'utf8');
    fs.renameSync(tempFile, filePath);

    return true;

  } catch (e) {
    console.error(
      '❌ خطأ في كتابة الملف:',
      filePath,
      e.message
    );

    try {
      if (fs.existsSync(tempFile)) {
        fs.unlinkSync(tempFile);
      }
    } catch (_) {}

    return false;
  }
};

// ==================== 🟢 منع تكرار إشعارات الجهوزية والأحداث ==================== //

const readyNotifiedOrders = new Set();
const recentProcessedEvents = new Set(); // 🛡️ نظام منع تكرار الأحداث السريعة

const normalizeOrderId = (id) => {
  if (id === undefined || id === null || id === '') {
    return null;
  }

  return String(id).trim() || null;
};

// ==================== 🟢 تهيئة الملفات (مع الحفاظ على البيانات الموجودة وعدم تصفيرها) ==================== //

const initializeJsonFile = (filePath) => {
  if (!fs.existsSync(filePath)) {
    fs.writeFileSync(
      filePath,
      JSON.stringify([], null, 2),
      'utf8'
    );
    console.log('📄 تم إنشاء الملف الافتراضي:', path.basename(filePath));
  } else {
    try {
      const content = fs.readFileSync(filePath, 'utf8');
      if (content.trim() === '') {
        fs.writeFileSync(filePath, JSON.stringify([], null, 2), 'utf8');
      }
    } catch (e) {
      fs.writeFileSync(filePath, JSON.stringify([], null, 2), 'utf8');
    }
  }
};

[
  menuFile,
  invoicesFile,
  cancelledFile,
  employeesFile,
  advancesFile,
  leavesFile, // 🌟 ملف الإجازات الجديد
  ratingsFile,
  reportsFile,
  kitchenOrdersFile,
  activeOrdersFile,
  deletedIdsFile
].forEach(initializeJsonFile);

if (!fs.existsSync(registerStateFile)) {
  writeJsonFile(registerStateFile, [{ lastRegisterCloseTimestamp: 0 }]);
}

// ==================== 🛡️ حماية الطلبات المحذوفة وحالة إغلاق الصندوق ==================== //

const deletedOrderIds = new Set(
  readJsonFile(deletedIdsFile)
    .map((x) => normalizeOrderId(x))
    .filter(Boolean)
);

const persistDeletedOrderIds = () => {
  writeJsonFile(deletedIdsFile, Array.from(deletedOrderIds));
};

const markOrderAsDeleted = (orderId) => {
  const normId = normalizeOrderId(orderId);
  if (!normId) return;
  if (!deletedOrderIds.has(normId)) {
    deletedOrderIds.add(normId);
    persistDeletedOrderIds();
  }
};

const readRegisterCloseTimestamp = () => {
  const rows = readJsonFile(registerStateFile);
  const raw = rows[0]?.lastRegisterCloseTimestamp;
  const num = Number(raw);
  return Number.isFinite(num) && num > 0 ? num : 0;
};

let lastRegisterCloseTimestamp = readRegisterCloseTimestamp();

const setRegisterCloseTimestamp = (ts) => {
  lastRegisterCloseTimestamp = Number(ts) || Date.now();
  writeJsonFile(registerStateFile, [{
    lastRegisterCloseTimestamp,
    closedAt: getLocalDateTimeString()
  }]);
};

const isOrderBeforeLastRegisterClose = (order) => {
  if (!lastRegisterCloseTimestamp || !order || typeof order !== 'object') {
    return false;
  }
  const orderTs = Number(order.createdAtTimestamp || order.timestamp || 0);
  if (orderTs > 0 && orderTs <= lastRegisterCloseTimestamp) {
    return true;
  }
  return false;
};

// ==================== 📦 الطلبات النشطة واسترجاعها التلقائي من التخزين الدائم ==================== //

let serverActiveOrders = readJsonFile(activeOrdersFile).filter((order) => {
  const oid = normalizeOrderId(order?.id ?? order?.orderId);
  if (!oid) return false;
  if (deletedOrderIds.has(oid)) return false;
  if (isOrderBeforeLastRegisterClose(order)) return false;
  return true;
});
let kitchenOrders = [];

const saveActiveOrders = () => {
  writeJsonFile(activeOrdersFile, serverActiveOrders);
};

// ==================== 📦 حفظ/تحديث فاتورة واحدة في invoices.json ==================== //
const upsertInvoiceRecord = (invoiceData, { overwriteExisting = true } = {}) => {
  if (!invoiceData || typeof invoiceData !== 'object') {
    return { saved: false, invoices: readJsonFile(invoicesFile), changed: false };
  }

  const normOrderId = normalizeOrderId(invoiceData.orderId ?? invoiceData.id);
  if (!normOrderId || deletedOrderIds.has(normOrderId)) {
    return { saved: false, invoices: readJsonFile(invoicesFile), changed: false };
  }

  let invoices = readJsonFile(invoicesFile);
  const nowStr = getLocalDateTimeString();
  const existingIndex = invoices.findIndex(
    (inv) => normalizeOrderId(inv.orderId ?? inv.id) === normOrderId
  );

  if (existingIndex === -1) {
    invoices.push({
      ...invoiceData,
      id: normOrderId,
      orderId: normOrderId,
      createdAt: invoiceData.createdAt || nowStr,
      receivedAt: invoiceData.receivedAt || nowStr
    });
  } else if (overwriteExisting) {
    const prev = invoices[existingIndex];
    invoices[existingIndex] = {
      ...prev,
      ...invoiceData,
      id: normOrderId,
      orderId: normOrderId,
      createdAt: prev.createdAt || invoiceData.createdAt || nowStr,
      receivedAt: prev.receivedAt || invoiceData.receivedAt || nowStr,
      updatedAt: nowStr
    };
  } else {
    return { saved: true, invoices, changed: false };
  }

  const ok = writeJsonFile(invoicesFile, invoices);
  return { saved: ok, invoices, changed: ok };
};

// ==================== 📦 أرشفة الفواتير للمدير (مع حماية تامة ضد تكرارها وعودتها) ==================== //
const checkAndArchiveCompletedOrders = () => {
  const finishedOrders = serverActiveOrders.filter(o => {
    const status = String(o.status || '').toLowerCase();
    return ['delivered', 'completed', 'paid'].includes(status) && !o.isArchived;
  });

  if (finishedOrders.length > 0) {
    let invoices = readJsonFile(invoicesFile);
    let hasNewInvoices = false;

    finishedOrders.forEach(order => {
      const orderId = normalizeOrderId(order.id ?? order.orderId);
      if (!orderId || deletedOrderIds.has(orderId)) return;

      const exists = invoices.some(inv => normalizeOrderId(inv.orderId ?? inv.id) === orderId);
      if (!exists) {
        const exactServerTime = order.createdAt || getLocalDateTimeString();
        invoices.push({
          ...order,
          id: orderId,
          orderId: orderId,
          createdAt: order.createdAt || exactServerTime,
          receivedAt: order.createdAt || exactServerTime,
          archivedAt: exactServerTime,
          archiveReason: 'Archived finished order for manager record'
        });
        order.isArchived = true;
        hasNewInvoices = true;
      }
    });

    if (hasNewInvoices) {
      writeJsonFile(invoicesFile, invoices);
      saveActiveOrders();
      io.emit('update_admin_invoices', invoices);
    }
  }
};

// ==================== 👥 معالجة قوائم الموظفين والسلف والإجازات ==================== //

const normalizeListPayload = (payload, possibleKeys = []) => {
  let target = payload;
  if (Array.isArray(payload) && payload.length === 1 && (Array.isArray(payload[0]) || (payload[0] && typeof payload[0] === 'object'))) {
    target = payload[0];
  }

  if (Array.isArray(target)) {
    return target;
  }

  if (!target || typeof target !== 'object') {
    throw new Error('البيانات المرسلة ليست قائمة أو كائناً صالحاً');
  }

  for (const key of possibleKeys) {
    if (Array.isArray(target[key])) {
      return target[key];
    }
  }

  if (Array.isArray(target.data)) {
    return target.data;
  }

  if (Array.isArray(target.list)) {
    return target.list;
  }

  if (target.id !== undefined && target.id !== null) {
    return [target];
  }

  throw new Error('لم يتم العثور على قائمة بيانات داخل الإرسال');
};

const validateDataList = (list, listName) => {
  if (!Array.isArray(list)) {
    throw new Error(`قائمة ${listName} غير صالحة`);
  }

  for (let i = 0; i < list.length; i++) {
    const item = list[i];

    if (
      item === null ||
      typeof item !== 'object' ||
      Array.isArray(item)
    ) {
      throw new Error(
        `العنصر رقم ${i + 1} في قائمة ${listName} غير صالح`
      );
    }
  }

  return true;
};

const saveDataList = (filePath, incomingList, listName) => {
  validateDataList(incomingList, listName);

  const saved = writeJsonFile(filePath, incomingList);

  if (!saved) {
    throw new Error(`فشل حفظ قائمة ${listName} على القرص`);
  }

  const savedList = readJsonFile(filePath);

  if (!Array.isArray(savedList)) {
    throw new Error(
      `فشل استرجاع قائمة ${listName} بعد الحفظ`
    );
  }

  return savedList;
};

// ==================== 🍳 إدارة طلبات المطبخ ==================== //

const getKitchenOrderId = (order) => {
  if (!order || typeof order !== 'object') return null;

  const id = order.id ?? order.orderId;

  return normalizeOrderId(id);
};

const isFinalKitchenStatus = (status) => {
  const finalStatuses = [
    'ready',
    'completed',
    'delivered',
    'paid',
    'cancelled'
  ];

  return finalStatuses.includes(
    String(status || '').toLowerCase()
  );
};

const saveKitchenOrders = () => {
  const saved = writeJsonFile(kitchenOrdersFile, kitchenOrders);

  if (saved) {
    console.log(
      `💾 تم حفظ طلبات المطبخ. العدد: ${kitchenOrders.length}`
    );
  }

  return saved;
};

const upsertKitchenOrder = (orderData) => {
  if (!orderData || typeof orderData !== 'object') {
    console.warn('⚠️ طلب مطبخ غير صالح');
    return false;
  }

  const orderId = getKitchenOrderId(orderData);

  if (!orderId) {
    console.warn('⚠️ طلب المطبخ لا يحتوي على id أو orderId');
    return false;
  }

  if (deletedOrderIds.has(orderId)) {
    return false;
  }

  const existingIndex = kitchenOrders.findIndex(
    (order) => getKitchenOrderId(order) === orderId
  );

  if (existingIndex !== -1) {
    kitchenOrders[existingIndex] = {
      ...kitchenOrders[existingIndex],
      ...orderData
    };
  } else {
    kitchenOrders.push(orderData);
  }

  return saveKitchenOrders();
};

const removeKitchenOrder = (orderId) => {
  const normalizedId = normalizeOrderId(orderId);
  if (!normalizedId) {
    return false;
  }

  const oldLength = kitchenOrders.length;

  kitchenOrders = kitchenOrders.filter(
    (order) => getKitchenOrderId(order) !== normalizedId
  );

  if (kitchenOrders.length !== oldLength) {
    saveKitchenOrders();

    console.log(
      `🗑️ تم حذف الطلب #${normalizedId} من المطبخ`
    );

    return true;
  }

  return false;
};

const loadKitchenOrders = () => {
  try {
    kitchenOrders = readJsonFile(kitchenOrdersFile);

    const uniqueOrders = new Map();

    kitchenOrders.forEach((order) => {
      const orderId = getKitchenOrderId(order);

      if (!orderId) return;

      if (deletedOrderIds.has(orderId)) return;

      if (isOrderBeforeLastRegisterClose(order)) return;

      if (isFinalKitchenStatus(order.status)) return;

      uniqueOrders.set(orderId, order);
    });

    kitchenOrders = Array.from(uniqueOrders.values());

    saveKitchenOrders();

    console.log(
      `🍳 تم استرجاع ${kitchenOrders.length} طلب من المطبخ`
    );

  } catch (e) {
    console.error('❌ خطأ في تحميل طلبات المطبخ:', e);
    kitchenOrders = [];
  }
};

loadKitchenOrders();

// ==================== 🛠️ استرجاع لمرة واحدة للطلبات المفقودة ==================== //
const recoverMissingActiveOrdersOnce = () => {
  const markerFile = path.join(dataDir, '.orders_recovered_v1');
  if (fs.existsSync(markerFile)) return;

  try {
    const backupFile = path.join(dataDir, `active_orders.bak_${Date.now()}.json`);
    if (fs.existsSync(activeOrdersFile)) {
      fs.copyFileSync(activeOrdersFile, backupFile);
    }

    const invoices = readJsonFile(invoicesFile);
    const rawKitchen = readJsonFile(kitchenOrdersFile);
    const map = new Map();

    for (const o of [...invoices, ...rawKitchen, ...kitchenOrders, ...serverActiveOrders]) {
      const oid = normalizeOrderId(o?.id ?? o?.orderId);
      if (!oid || deletedOrderIds.has(oid)) continue;
      map.set(oid, {
        ...(map.get(oid) || {}),
        ...o,
        id: oid,
        orderId: oid
      });
    }

    serverActiveOrders = Array.from(map.values());
    saveActiveOrders();
    fs.writeFileSync(markerFile, new Date().toISOString(), 'utf8');
    console.log(`♻️ تم الاسترجاع لمرة واحدة. إجمالي الطلبات: ${serverActiveOrders.length}`);
  } catch (e) {
    console.error('⚠️ فشل الاسترجاع التلقائي للطلبات:', e.message);
  }
};
recoverMissingActiveOrdersOnce();

// ==================== 📦 دمج مؤقت غير مفلتر لإظهار كافة الطلبات غير المحذوفة ==================== //
const buildCombinedOrdersSnapshot = () => {
  const invoices = readJsonFile(invoicesFile);
  const rawKitchen = readJsonFile(kitchenOrdersFile);
  const rawActive = readJsonFile(activeOrdersFile);
  const map = new Map();

  for (const o of [...invoices, ...rawKitchen, ...kitchenOrders, ...rawActive, ...serverActiveOrders]) {
    const oid = normalizeOrderId(o?.id ?? o?.orderId);
    if (!oid || deletedOrderIds.has(oid)) continue;
    map.set(oid, {
      ...(map.get(oid) || {}),
      ...o,
      id: oid,
      orderId: oid
    });
  }

  return Array.from(map.values());
};

// ==================== 🔔 إرسال إشعار جهوزية موحد ==================== //

const notifyOrderReady = (orderData) => {
  if (!orderData || typeof orderData !== 'object') {
    return false;
  }

  const orderId = normalizeOrderId(
    orderData.id ?? orderData.orderId
  );

  if (!orderId) {
    console.warn('⚠️ تعذر إرسال إشعار الجهوزية: رقم الطلب مفقود');
    return false;
  }

  if (deletedOrderIds.has(orderId)) {
    return false;
  }

  const activeOrder = serverActiveOrders.find(
    (order) => getKitchenOrderId(order) === orderId
  );

  const kitchenOrder = kitchenOrders.find(
    (order) => getKitchenOrderId(order) === orderId
  );

  const readyPayload = {
    ...(activeOrder || {}),
    ...(kitchenOrder || {}),
    ...orderData,
    id: orderId,
    orderId: orderId,
    status: 'ready'
  };

  if (readyPayload.isDelivery === true) {
    io.emit('driver_new_order', readyPayload);
    console.log(`🛵 تم إرسال طلب الدليفري الجاهز #${orderId} بكل تفاصيله لشاشة السائقين بنجاح`);
  }

  const isFromCashier =
    readyPayload.fromCustomerApp !== true &&
    (readyPayload.fromCashier === true ||
    readyPayload.isCashierOrder === true ||
    readyPayload.isDirectOrder === true ||
    readyPayload.orderType === 'direct' ||
    String(readyPayload.tableNumber || '').includes('كاشير') ||
    String(readyPayload.tableNumber || '').includes('طلب مباشر') ||
    String(readyPayload.tableNumber || '').includes('سفري') ||
    !activeOrder?.fromCustomerApp);

  if (isFromCashier) {
    console.log(`ℹ️ الطلب #${orderId} منشأ من الكاشير، لن يتم إرسال إشعار النغمة أبداً.`);
    return false;
  }

  if (readyNotifiedOrders.has(orderId)) {
    console.log(
      `🔁 تم منع تكرار إشعار الجهوزية للطلب #${orderId}`
    );
    return false;
  }

  readyNotifiedOrders.add(orderId);

  const activeIndex = serverActiveOrders.findIndex(
    (order) => getKitchenOrderId(order) === orderId
  );

  if (activeIndex !== -1) {
    serverActiveOrders[activeIndex] = {
      ...serverActiveOrders[activeIndex],
      ...readyPayload,
      status: 'ready'
    };
    saveActiveOrders();
  }

  io.emit('order_ready_for_customer', readyPayload);

  console.log(
    `🔔 تم إرسال إشعار جهوزية الطلب #${orderId} للزبون بنجاح`
  );

  return true;
};

// ==================== 🍽️ قائمة الطعام (تعديل جذري لضمان ثبات الترتيب والأسعار) ==================== //

let menuCache = null;
let menuSaveTimer = null;
let pendingMenuSnapshot = null;

const getMenuData = () => {
  if (Array.isArray(menuCache)) {
    return menuCache;
  }
  menuCache = readJsonFile(menuFile);
  return menuCache;
};

const flushMenuToDiskAndBroadcast = (snapshot) => {
  try {
    const saved = writeJsonFile(menuFile, snapshot);
    if (!saved) {
      console.error('❌ فشل حفظ قائمة الطعام على القرص');
      return false;
    }

    const persistedMenu = readJsonFile(menuFile);
    menuCache = persistedMenu;

    console.log(
      '💾 تم حفظ قائمة الطعام والترتيب والأسعار بنجاح. العدد:',
      persistedMenu.length,
      '| الملف:',
      menuFile
    );

    io.emit('admin_menu_updated', persistedMenu);
    io.emit('initial_menu_data', persistedMenu);
    io.emit('menu_data', persistedMenu);

    return true;
  } catch (e) {
    console.error('خطأ في حفظ قائمة الطعام:', e);
    return false;
  }
};

const saveAndBroadcastMenu = (newMenu, { immediate = false } = {}) => {
  try {
    if (!Array.isArray(newMenu)) {
      console.error('❌ رفض حفظ المنيو: البيانات ليست مصفوفة');
      return false;
    }

    const validMenu = newMenu.every(
      (item) => item && typeof item === 'object' && !Array.isArray(item)
    );

    if (!validMenu) {
      console.error('❌ رفض حفظ المنيو: يوجد عنصر غير صالح داخل القائمة');
      return false;
    }

    const menuSnapshot = JSON.parse(JSON.stringify(newMenu));
    menuCache = menuSnapshot;
    pendingMenuSnapshot = menuSnapshot;

    if (immediate) {
      if (menuSaveTimer) {
        clearTimeout(menuSaveTimer);
        menuSaveTimer = null;
      }
      const snapshotToFlush = pendingMenuSnapshot;
      pendingMenuSnapshot = null;
      return flushMenuToDiskAndBroadcast(snapshotToFlush);
    }

    if (menuSaveTimer) {
      clearTimeout(menuSaveTimer);
    }
    menuSaveTimer = setTimeout(() => {
      menuSaveTimer = null;
      if (pendingMenuSnapshot) {
        const snapshotToFlush = pendingMenuSnapshot;
        pendingMenuSnapshot = null;
        flushMenuToDiskAndBroadcast(snapshotToFlush);
      }
    }, 350);

    io.emit('admin_menu_updated', menuSnapshot);
    io.emit('menu_data', menuSnapshot);
    return true;
  } catch (e) {
    console.error('خطأ في حفظ قائمة الطعام:', e);
    return false;
  }
};

const upsertMenuItem = (itemData) => {
  if (!itemData || typeof itemData !== 'object' || Array.isArray(itemData)) {
    return null;
  }

  const currentMenu = [...getMenuData()];
  const normalizedItem = { ...itemData };
  if (!normalizedItem.id) {
    normalizedItem.id = Date.now().toString() + Math.floor(Math.random() * 1000);
  }

  const index = currentMenu.findIndex(
    (i) => i && i.id != null && i.id.toString() === normalizedItem.id.toString()
  );

  let savedItem;
  if (index !== -1) {
    savedItem = { ...currentMenu[index], ...normalizedItem };
    currentMenu[index] = savedItem;
  } else {
    savedItem = normalizedItem;
    currentMenu.push(savedItem);
  }

  saveAndBroadcastMenu(currentMenu);
  io.emit('menu_item_updated', savedItem);
  return savedItem;
};

// ==================== 🛠️ REST API ==================== //

// تشخيص سريع للأعداد والملفات الموجودة
app.get('/api/debug-orders-count', (req, res) => {
  try {
    const files = fs.readdirSync(dataDir).filter((f) => f.endsWith('.json'));
    const summary = {};
    for (const f of files) {
      const arr = readJsonFile(path.join(dataDir, f));
      summary[f] = Array.isArray(arr) ? arr.length : 0;
    }
    const combinedCount = buildCombinedOrdersSnapshot().length;
    res.json({
      dataDir,
      serverActiveOrdersCount: serverActiveOrders.length,
      kitchenOrdersCount: kitchenOrders.length,
      combinedUnfilteredOrdersCount: combinedCount,
      deletedOrderIdsCount: deletedOrderIds.size,
      lastRegisterCloseTimestamp,
      files: summary
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/menu', (req, res) => {
  try {
    res.json(getMenuData());
  } catch (e) {
    res.status(500).json({
      error: 'فشل في جلب قائمة الطعام'
    });
  }
});

app.get('/api/invoices', (req, res) => {
  try {
    res.json(readJsonFile(invoicesFile));
  } catch (e) {
    res.status(500).json({
      error: 'فشل في جلب الفواتير'
    });
  }
});

app.get('/api/employees', (req, res) => {
  try {
    res.json(readJsonFile(employeesFile));
  } catch (e) {
    res.status(500).json({
      error: 'فشل في جلب الموظفين'
    });
  }
});

app.get('/api/advances', (req, res) => {
  try {
    res.json(readJsonFile(advancesFile));
  } catch (e) {
    res.status(500).json({
      error: 'فشل في جلب السلف والدفعات'
    });
  }
});

app.get('/api/leaves', (req, res) => {
  try {
    res.json(readJsonFile(leavesFile));
  } catch (e) {
    res.status(500).json({
      error: 'فشل في جلب الإجازات'
    });
  }
});

app.get('/api/exchange-rate', (req, res) => {
  try {
    res.json({
      exchangeRate: currentExchangeRate
    });
  } catch (e) {
    res.status(500).json({
      error: 'فشل في جلب سعر الصرف'
    });
  }
});

// ==================== REST API تحديث المنيو (حفظ المصفوفة كاملة للترتيب) ==================== //

app.post('/api/menu', (req, res) => {
  try {
    const body = req.body;

    if (!Array.isArray(body)) {
      return res.status(400).json({
        success: false,
        error: 'يجب إرسال قائمة الطعام كاملة بصيغة مصفوفة'
      });
    }

    const saved = saveAndBroadcastMenu(body, { immediate: true });
    if (!saved) {
      return res.status(500).json({
        success: false,
        error: 'فشل حفظ قائمة الطعام على السيرفر'
      });
    }

    const persistedMenu = getMenuData();
    return res.status(200).json({
      success: true,
      menu: persistedMenu,
      count: persistedMenu.length
    });
  } catch (e) {
    console.error('❌ خطأ POST /api/menu:', e);
    return res.status(500).json({
      success: false,
      error: 'فشل في تحديث قائمة الطعام'
    });
  }
});

app.post('/api/menu/item', (req, res) => {
  try {
    const savedItem = upsertMenuItem(req.body);
    if (!savedItem) {
      return res.status(400).json({
        success: false,
        error: 'يجب إرسال بيانات وجبة واحدة صالحة'
      });
    }

    return res.status(200).json({
      success: true,
      item: savedItem,
      count: getMenuData().length
    });
  } catch (e) {
    console.error('❌ خطأ POST /api/menu/item:', e);
    return res.status(500).json({
      success: false,
      error: 'فشل في حفظ الوجبة على السيرفر'
    });
  }
});

// ==================== ⏱️ مؤقتات المطبخ ==================== //

const kitchenTimers = {};

// ==================== ⚡ SOCKET.IO ==================== //

io.on('connection', (socket) => {

  console.log('⚡ جهاز متصل جديد:', socket.id);

  // ==================== إرسال البيانات الأولية ==================== //

  socket.emit('initial_menu_data', getMenuData());
  socket.emit('menu_data', getMenuData());

  socket.emit('initial_invoices', readJsonFile(invoicesFile));
  socket.emit('initial_cancelled_orders', readJsonFile(cancelledFile));

  socket.emit('initial_employees_data', readJsonFile(employeesFile));
  socket.emit('initial_advances_data', readJsonFile(advancesFile));
  socket.emit('initial_leaves_data', readJsonFile(leavesFile)); // 🌟 إرسال الإجازات الأولية

  socket.emit('initial_ratings_data', readJsonFile(ratingsFile));
  socket.emit('initial_reports_data', readJsonFile(reportsFile));

  socket.emit('exchange_rate_updated', {
    exchangeRate: currentExchangeRate
  });

  socket.emit('initial_kitchen_orders', kitchenOrders);

  // ==================== 🔄 طلب مزامنة الفواتير والتقارير ==================== //

  socket.on('get_invoices', () => {
    const invoices = readJsonFile(invoicesFile);
    socket.emit('initial_invoices', invoices);
    socket.emit('update_admin_invoices', invoices);
  });

  socket.on('request_admin_refresh_data', () => {
    socket.emit('initial_invoices', readJsonFile(invoicesFile));
    socket.emit('initial_cancelled_orders', readJsonFile(cancelledFile));
    socket.emit('initial_ratings_data', readJsonFile(ratingsFile));
    socket.emit('initial_reports_data', readJsonFile(reportsFile));
  });

  // ==================== 📦 طلبات الكاشير ==================== //

  socket.on('get_active_orders', () => {
    const combinedOrders = buildCombinedOrdersSnapshot();
    socket.emit('initial_orders', combinedOrders);

    console.log(
      `📦 تم إرسال ${combinedOrders.length} طلب مدمج غير مفلتر للكاشير (النشط: ${serverActiveOrders.length})`
    );
  });

  socket.on('get_today_orders', () => {
    const combinedOrders = buildCombinedOrdersSnapshot();
    socket.emit('initial_orders', combinedOrders);
    console.log(`📦 تم إرسال سجل طلبات اليوم المدمج للكاشير (${combinedOrders.length} طلب).`);
  });

  socket.on('get_driver_orders', () => {
    const readyDeliveryOrders = serverActiveOrders.filter(
      order => order.isDelivery === true && String(order.status || '').toLowerCase() === 'ready'
    );
    socket.emit('initial_orders', readyDeliveryOrders);
    console.log(`🛵 تم إرسال ${readyDeliveryOrders.length} طلب دليفري جاهز للسائق`);
  });

  socket.on('clear_server_active_orders', () => {
    console.log('🛡️ تم منع تفريغ طلبات الكاشير - الطلبات محمية ولا تُحذف إلا عند إغلاق الصندوق وإرسال التقرير اليومي');
    socket.emit('initial_orders', buildCombinedOrdersSnapshot());
  });

  // ==================== 🍳 طلبات المطبخ ==================== //

  socket.on('get_kitchen_orders', () => {
    socket.emit('initial_kitchen_orders', kitchenOrders);

    console.log(
      `📥 تم إرسال ${kitchenOrders.length} طلب للمطبخ`
    );
  });

  // ==================== 🍽️ المنيو (تحديث آمن ودعم الترتيب والوجبات الجديدة والأسعار) ==================== //

  socket.on('get_menu', () => {
    const menu = getMenuData();

    socket.emit('initial_menu_data', menu);
    socket.emit('admin_menu_updated', menu);
    socket.emit('menu_data', menu);
  });

  socket.on('fetch_menu', () => {
    const menu = getMenuData();

    socket.emit('initial_menu_data', menu);
    socket.emit('admin_menu_updated', menu);
    socket.emit('menu_data', menu);
  });

  socket.on('clear_printed_invoices', () => {
    const saved = writeJsonFile(invoicesFile, []);

    if (!saved) return;

    serverActiveOrders.forEach(o => o.isArchived = true);
    saveActiveOrders();

    io.emit('initial_invoices', []);
    io.emit('update_admin_invoices', []);

    console.log('🗑️ تم تصدير الفواتير المسجلة وحذفها نهائياً من السيرفر والملف بناءً على طلب المدير');
  });

  socket.on('clear_cancelled_orders', () => {
    const saved = writeJsonFile(cancelledFile, []);

    if (!saved) return;

    io.emit('initial_cancelled_orders', []);

    console.log('🗑️ تم تفريغ وحذف الطلبات الملغاة نهائياً من السيرفر والملف بناءً على طلب المدير');
  });

  socket.on('clear_ratings', () => {
    const saved = writeJsonFile(ratingsFile, []);

    if (!saved) {
      console.error('❌ فشل تفريغ ملف التقييمات على السيرفر');
      return;
    }

    io.emit('initial_ratings_data', []);
    io.emit('admin_ratings_cleared', []);

    console.log('⭐🗑️ تم تفريغ وحذف تقييمات العملاء نهائياً من السيرفر وملف ratings.json بناءً على طلب المدير');
  });

  socket.on('delete_daily_report', (reportDate) => {
    let reports = readJsonFile(reportsFile);

    reports = reports.filter(rep => rep['date']?.toString() !== reportDate?.toString());

    const saved = writeJsonFile(reportsFile, reports);
    if (!saved) {
      console.error('❌ فشل حذف التقرير من السيرفر');
      return;
    }

    io.emit('initial_reports_data', reports);
    console.log(`📊🗑️ تم حذف تقرير الإغلاق بتاريخ (${reportDate}) نهائياً من السيرفر والملف بنجاح`);
  });

  socket.on('admin_update_menu', (newMenuData, acknowledgement) => {
    if (Array.isArray(newMenuData)) {
      const success = saveAndBroadcastMenu(newMenuData, { immediate: true });
      if (typeof acknowledgement === 'function') {
        acknowledgement({
          success,
          menu: success ? getMenuData() : undefined
        });
      }
    } else if (newMenuData && typeof newMenuData === 'object') {
      let currentMenu = [...getMenuData()];

      let itemsToProcess = [];
      if (Array.isArray(newMenuData.menu)) {
        itemsToProcess = newMenuData.menu;
      } else if (Array.isArray(newMenuData.items)) {
        itemsToProcess = newMenuData.items;
      } else {
        itemsToProcess = [newMenuData];
      }

      itemsToProcess.forEach(itemData => {
        if (!itemData) return;
        if (!itemData.id) {
          itemData.id = Date.now().toString() + Math.floor(Math.random() * 1000);
        }

        const index = currentMenu.findIndex(
          (i) => i.id != null &&
            i.id.toString() === itemData.id.toString()
        );

        if (index !== -1) {
          currentMenu[index] = {
            ...currentMenu[index],
            ...itemData
          };
        } else {
          currentMenu.push(itemData);
        }
      });

      const success = saveAndBroadcastMenu(currentMenu, { immediate: true });
      if (typeof acknowledgement === 'function') {
        acknowledgement({
          success,
          menu: success ? getMenuData() : undefined
        });
      }
    }
  });

  socket.on('update_menu_item', (itemData, acknowledgement) => {
    const savedItem = upsertMenuItem(itemData);
    if (typeof acknowledgement === 'function') {
      acknowledgement({
        success: Boolean(savedItem),
        item: savedItem
      });
    }
  });

  // ========================================================= //
  // ==================== 👥 الموظفون ======================== //
  // ========================================================= //

  socket.on('update_employees_list', (empDataList, callback) => {
    console.log('');
    console.log('📨 استقبل السيرفر طلب تحديث الموظفين');
    console.log('🔌 مصدر الإرسال:', socket.id);

    try {
      const listToSave = normalizeListPayload(
        empDataList,
        ['employees', 'employeeList', 'employeesList']
      );

      console.log(`👥 عدد الموظفين المستلمين: ${listToSave.length}`);

      const savedEmployees = saveDataList(
        employeesFile,
        listToSave,
        'الموظفين'
      );

      console.log(`✅ تم حفظ الموظفين بنجاح في: ${employeesFile}`);
      console.log(`📊 العدد النهائي المحفوظ: ${savedEmployees.length}`);

      io.emit('employees_data_updated', savedEmployees);
      io.emit('initial_employees_data', savedEmployees);

      if (typeof callback === 'function') {
        callback({
          ok: true,
          count: savedEmployees.length,
          message: 'تم حفظ الموظفين بنجاح'
        });
      }

    } catch (e) {
      console.error('❌ فشل حفظ الموظفين:', e.message);

      if (typeof callback === 'function') {
        callback({
          ok: false,
          count: 0,
          message: e.message
        });
      }
    }
  });

  // ========================================================= //
  // ==================== 💸 السلف والدفعات ================== //
  // ========================================================= //

  socket.on('update_advances_list', (advDataList, callback) => {
    console.log('');
    console.log('📨 استقبل السيرفر طلب تحديث السلف والدفعات');
    console.log('🔌 مصدر الإرسال:', socket.id);

    try {
      const listToSave = normalizeListPayload(
        advDataList,
        ['advances', 'advanceList', 'advancesList']
      );

      console.log(`💸 عدد السلف والدفعات المستلمة: ${listToSave.length}`);

      const savedAdvances = saveDataList(
        advancesFile,
        listToSave,
        'السلف والدفعات'
      );

      console.log(`✅ تم حفظ السلف والدفعات بنجاح في: ${advancesFile}`);
      console.log(`📊 العدد النهائي المحفوظ: ${savedAdvances.length}`);

      io.emit('advances_data_updated', savedAdvances);
      io.emit('initial_advances_data', savedAdvances);

      if (typeof callback === 'function') {
        callback({
          ok: true,
          count: savedAdvances.length,
          message: 'تم حفظ السلف والدفعات بنجاح'
        });
      }

    } catch (e) {
      console.error('❌ فشل حفظ السلف والدفعات:', e.message);

      if (typeof callback === 'function') {
        callback({
          ok: false,
          count: 0,
          message: e.message
        });
      }
    }
  });

  // ========================================================= //
  // ==================== 🌴 الإجازات ======================== //
  // ========================================================= //

  socket.on('update_leaves_list', (leavesDataList, callback) => {
    console.log('');
    console.log('📨 استقبل السيرفر طلب تحديث الإجازات');
    console.log('🔌 مصدر الإرسال:', socket.id);

    try {
      const listToSave = normalizeListPayload(
        leavesDataList,
        ['leaves', 'leaveList', 'leavesList']
      );

      console.log(`🌴 عدد الإجازات المستلمة: ${listToSave.length}`);

      const savedLeaves = saveDataList(
        leavesFile,
        listToSave,
        'الإجازات'
      );

      console.log(`✅ تم حفظ الإجازات بنجاح في: ${leavesFile}`);
      console.log(`📊 العدد النهائي المحفوظ: ${savedLeaves.length}`);

      io.emit('leaves_data_updated', savedLeaves);
      io.emit('initial_leaves_data', savedLeaves);

      if (typeof callback === 'function') {
        callback({
          ok: true,
          count: savedLeaves.length,
          message: 'تم حفظ الإجازات بنجاح'
        });
      }

    } catch (e) {
      console.error('❌ فشل حفظ الإجازات:', e.message);

      if (typeof callback === 'function') {
        callback({
          ok: false,
          count: 0,
          message: e.message
        });
      }
    }
  });

  // ==================== 📥 استقبال طلبات الزبائن والكاشير ==================== //

  socket.on('send_order', (orderData, callback) => {

    if (!orderData || typeof orderData !== 'object') {
      console.warn('⚠️ تم استقبال طلب غير صالح');
      return;
    }

    const orderId = normalizeOrderId(
      orderData.id ?? orderData.orderId
    );

    if (!orderId) {
      console.warn('⚠️ تم استقبال طلب دون رقم معرف');
      return;
    }

    if (deletedOrderIds.has(orderId)) {
      if (typeof callback === 'function') {
        callback({ success: true, ignored: true, deleted: true, orderId });
      }
      return;
    }

    const eventKey = `send_order_${orderId}`;
    if (recentProcessedEvents.has(eventKey)) {
      if (typeof callback === 'function') {
        callback({ success: true, orderId, ignored: true });
      }
      return;
    }
    recentProcessedEvents.add(eventKey);
    setTimeout(() => recentProcessedEvents.delete(eventKey), 3000);

    let source = orderData.orderSource || 'cashier';
    if (orderData.isDelivery === true) {
      source = 'delivery';
    } else if (orderData.fromCustomerApp === true) {
      source = 'customer';
    }

    const incomingInvoiceNumber = orderData.invoiceNumber ?? orderData.orderNumber;
    const hasLocalNumber = incomingInvoiceNumber !== undefined && incomingInvoiceNumber !== null && String(incomingInvoiceNumber).trim() !== '';
    const serialInvoiceNumber = hasLocalNumber ? incomingInvoiceNumber : orderId;
    const exactServerTime = getLocalDateTimeString();
    const nowTs = Date.now();
    const initialStatus = 'pending';

    const normalizedOrder = {
      ...orderData,
      id: orderId,
      orderId: orderId,
      invoiceNumber: serialInvoiceNumber,
      orderNumber: serialInvoiceNumber,
      createdAt: exactServerTime,
      createdAtTimestamp: nowTs,
      status: initialStatus,
      fromCustomerApp: source === 'customer',
      fromCashier: false
    };

    const existingIndex = serverActiveOrders.findIndex(
      (o) => getKitchenOrderId(o) === orderId
    );

    if (existingIndex !== -1) {
      const existingOrder = serverActiveOrders[existingIndex];
      const existingStatus = String(existingOrder.status || '').toLowerCase();
      console.log(`🛡️ تم تجاهل إعادة إرسال الطلب الموجود #${orderId} (الحالة: ${existingStatus}).`);
      if (typeof callback === 'function') {
        callback({
          success: true,
          ignored: true,
          status: existingStatus,
          orderId,
          invoiceNumber: existingOrder.invoiceNumber ?? serialInvoiceNumber
        });
      }
      return;
    }

    serverActiveOrders.push(normalizedOrder);
    saveActiveOrders();

    console.log(`⏳ [طلب معلق] تم استلام طلب (${source}) #${orderId} بحالة معلق ولن يدخل المطبخ إلا بموافقة الكاشير.`);

    io.emit('new_order', normalizedOrder);
    socket.broadcast.emit('new_order_to_cashier', normalizedOrder);

    if (typeof callback === 'function') {
      callback({
        success: true,
        invoiceNumber: serialInvoiceNumber,
        orderNumber: serialInvoiceNumber,
        orderId: orderId,
        createdAt: exactServerTime
      });
    }

    console.log(`📥 [${source.toUpperCase()}] تم حفظ الطلب رقم ${serialInvoiceNumber} بنجاح.`);
  });

  // ==================== 🔄 أحداث المزامنة الفورية للتعديل والحذف بين المتصفحات ==================== //

  socket.on('update_order_broadcast', (updatedOrder) => {
    if (!updatedOrder || typeof updatedOrder !== 'object') return;
    const orderId = normalizeOrderId(updatedOrder.id ?? updatedOrder.orderId);
    if (!orderId || deletedOrderIds.has(orderId)) return;

    const index = serverActiveOrders.findIndex(o => getKitchenOrderId(o) === orderId);
    if (index !== -1) {
      serverActiveOrders[index] = {
        ...serverActiveOrders[index],
        ...updatedOrder,
        id: orderId,
        orderId: orderId
      };
      saveActiveOrders();
    }

    socket.broadcast.emit('order_updated_broadcast', updatedOrder);
    console.log(`🔄 تم بث تعديل الطلب #${orderId} لكافة المتصفحات بنجاح.`);
  });

  socket.on('remove_order_broadcast', (data) => {
    if (!data) return;
    const orderId = normalizeOrderId(data.orderId ?? data.id);
    if (!orderId) return;

    removeKitchenOrder(orderId);

    io.emit('order_removed_broadcast', { orderId: orderId });
    console.log(`🗑️ تم بث إزالة الطلب #${orderId} من المطبخ مع بقائه محمياً لدى الكاشير.`);
  });

  // ==================== 🚀 تحويل الطلب للمدير ==================== //

  socket.on('cashier_forward_order', (orderData) => {

    if (!orderData || typeof orderData !== 'object') return;

    io.emit('new_order_to_manager', orderData);

    console.log(
      '🚀 تم إرسال الطلب للمدير:',
      orderData.id || orderData.orderId
    );
  });

  // ==================== 🛵 قبول طلب التوصيل من أحد السائقين وإزالته من عند البقية فقط ==================== //
  socket.on('driver_accept_order', (data) => {
    if (!data || typeof data !== 'object') return;
    const orderId = normalizeOrderId(data.orderId ?? data.id);
    if (!orderId) return;

    socket.broadcast.emit('driver_order_accepted', {
      orderId: orderId,
      driverSocketId: data.driverSocketId || socket.id
    });

    console.log(`🛵 تم قبول طلب الدليفري #${orderId} بواسطة السائق وتم إزالته من شاشات باقي الزملاء فقط.`);
  });

  socket.on('driver_accepted_order_notification', (data) => {
    if (!data || typeof data !== 'object') return;
    const orderId = normalizeOrderId(data.orderId ?? data.id);
    if (!orderId) return;

    io.emit('customer_order_on_the_way', {
      orderId: orderId,
      message: 'طلبكم في الطريق إليكم شاورما لاب لديكم لا خوف عليكم 🛵'
    });

    console.log(`🛵 تم إرسال إشعار تتبع الزبون للطلب #${orderId} بنجاح.`);
  });

  // ==================== 🔄 تحديث حالة الطلب العامة ==================== //

  socket.on('update_order_status', (statusData) => {

    if (!statusData || typeof statusData !== 'object') return;

    const orderId = normalizeOrderId(
      statusData.orderId ?? statusData.id
    );

    const status = String(
      statusData.status || ''
    ).toLowerCase();

    if (!orderId || deletedOrderIds.has(orderId)) return;

    const eventKey = `status_${orderId}_${status}`;
    if (recentProcessedEvents.has(eventKey)) return;
    recentProcessedEvents.add(eventKey);
    setTimeout(() => recentProcessedEvents.delete(eventKey), 3000);

    const orderIndex = serverActiveOrders.findIndex(
      (o) => getKitchenOrderId(o) === orderId
    );

    if (orderIndex !== -1) {
      const previousStatus = String(serverActiveOrders[orderIndex].status || '').toLowerCase();
      const terminalStatuses = ['delivered', 'cancelled', 'completed'];
      if (terminalStatuses.includes(previousStatus) && status !== previousStatus) {
        console.log(`🛡️ تم منع تغيير حالة الطلب النهائي #${orderId} من ${previousStatus} إلى ${status}.`);
        return;
      }

      serverActiveOrders[orderIndex] = {
        ...serverActiveOrders[orderIndex],
        ...statusData,
        id: orderId,
        orderId: orderId,
        status: status,
        ...(status === 'delivered' ? { isArchived: true } : {})
      };
      saveActiveOrders();
    }

    const normalizedStatusData = {
      ...statusData,
      id: orderId,
      orderId: orderId,
      status: status
    };

    io.emit('order_status_updated', normalizedStatusData);

    console.log(
      '🔄 تحديث حالة الطلب:',
      orderId,
      'إلى:',
      status
    );

    if (status === 'ready') {
      notifyOrderReady(normalizedStatusData);
    }

    if (isFinalKitchenStatus(status)) {

      removeKitchenOrder(orderId);

      io.emit('kitchen_order_updated', normalizedStatusData);

      if (kitchenTimers[orderId]) {
        clearTimeout(kitchenTimers[orderId]);
        delete kitchenTimers[orderId];

        console.log(
          `✅ تم إيقاف مؤقت الطلب #${orderId}`
        );
      }
    }

    checkAndArchiveCompletedOrders();
  });

  // ==================== 🛵 تسليم طلب الدليفري (الحل النهائي لمنع التكرار والدوامة) ==================== //

  socket.on('order_delivered_notification', (data) => {

    if (!data || typeof data !== 'object') return;

    const orderId = normalizeOrderId(
      data.orderId ?? data.id
    );

    if (!orderId || deletedOrderIds.has(orderId)) return;

    const eventKey = `delivered_${orderId}`;
    if (recentProcessedEvents.has(eventKey)) return;
    recentProcessedEvents.add(eventKey);
    setTimeout(() => recentProcessedEvents.delete(eventKey), 3000);

    console.log(
      `🛵 [تسليم نهائي] تم تسليم طلب الدليفري #${orderId} للزبون بنجاح ولن يتم تكراره.`
    );

    const orderIndex = serverActiveOrders.findIndex(
      (o) => getKitchenOrderId(o) === orderId
    );
    if (orderIndex !== -1) {
      const currentStatus = String(serverActiveOrders[orderIndex].status || '').toLowerCase();
      if (currentStatus === 'delivered') {
        console.log(`ℹ️ تم تجاهل إشعار تسليم مكرر للطلب #${orderId}.`);
        return;
      }
      if (currentStatus === 'cancelled') {
        console.log(`🛡️ تم تجاهل تسليم طلب ملغى #${orderId}.`);
        return;
      }
      serverActiveOrders[orderIndex] = {
        ...serverActiveOrders[orderIndex],
        status: 'delivered',
        isArchived: true
      };
      saveActiveOrders();
    }

    removeKitchenOrder(orderId);

    io.emit('order_status_updated', {
      ...data,
      id: orderId,
      orderId,
      status: 'delivered'
    });

    io.emit('order_delivered_notification', {
      ...data,
      orderId,
      status: 'delivered'
    });

    io.emit('order_removed_broadcast', { orderId: orderId });

    io.emit('kitchen_order_updated', {
      ...data,
      id: orderId,
      orderId,
      status: 'delivered'
    });

    if (kitchenTimers[orderId]) {
      clearTimeout(kitchenTimers[orderId]);
      delete kitchenTimers[orderId];
    }

    checkAndArchiveCompletedOrders();
  });

  // ==================== 👨‍🍳 إرسال الطلب للمطبخ وتثبيته في الطلبات المؤكدة ==================== //

  socket.on('send_to_kitchen', (orderData) => {

    if (!orderData || typeof orderData !== 'object') {
      console.error('❌ بيانات الطلب المرسل للمطبخ غير صالحة');
      return;
    }

    const orderId = getKitchenOrderId(orderData);

    if (!orderId) {
      console.error(
        '❌ طلب المطبخ لا يحتوي على id أو orderId'
      );
      return;
    }

    if (deletedOrderIds.has(orderId)) return;

    const eventKey = `kitchen_${orderId}`;
    if (recentProcessedEvents.has(eventKey)) return;
    recentProcessedEvents.add(eventKey);
    setTimeout(() => recentProcessedEvents.delete(eventKey), 3000);

    const normalizedOrder = {
      ...orderData,
      id: orderId,
      orderId: orderId,
      status: 'confirmed',
      fromCustomerApp: orderData.fromCustomerApp === true,
    };

    const activeIndex = serverActiveOrders.findIndex(
      (order) => getKitchenOrderId(order) === orderId
    );

    if (activeIndex !== -1) {
      const prevStatus = String(serverActiveOrders[activeIndex].status || '').toLowerCase();
      if (['delivered', 'cancelled', 'completed'].includes(prevStatus)) {
        return;
      }
      serverActiveOrders[activeIndex] = {
        ...serverActiveOrders[activeIndex],
        ...normalizedOrder,
        status: 'confirmed'
      };
    } else {
      serverActiveOrders.push(normalizedOrder);
    }
    saveActiveOrders();

    const saved = upsertKitchenOrder(normalizedOrder);

    if (!saved) {
      console.error(
        `❌ لم يتم تأكيد حفظ الطلب #${orderId}`
      );
    }

    io.emit('new_kitchen_order', normalizedOrder);
    io.emit('order_status_updated', normalizedOrder);

    console.log(
      `👨‍🍳 [تأكيد الكاشير] تم تأكيد الطلب #${orderId} وإرساله للمطبخ وانتقاله للطلبات المؤكدة بنجاح.`
    );

    if (kitchenTimers[orderId]) {
      clearTimeout(kitchenTimers[orderId]);
    }

    kitchenTimers[orderId] = setTimeout(() => {

      console.log(
        `⚠️ الطلب #${orderId} تأخر أكثر من 15 دقيقة`
      );

      io.emit('admin_order_delayed_warning', {
        orderId: orderId,
        tableNumber: normalizedOrder.tableNumber || '1',
        items: normalizedOrder.items || [],
        createdAt: normalizedOrder.createdAt || new Date().toISOString(),
        delayedMinutes: 15
      });

    }, 15 * 60 * 1000);
  });

  // ==================== 🔄 تحديث طلب المطبخ ==================== //

  socket.on('update_kitchen_order', (orderData) => {

    if (!orderData || typeof orderData !== 'object') {
      console.warn('⚠️ تحديث طلب مطبخ غير صالح');
      return;
    }

    const orderId = getKitchenOrderId(orderData);

    const status = String(
      orderData.status || ''
    ).toLowerCase();

    if (!orderId || deletedOrderIds.has(orderId)) {
      if (!orderId) console.warn('⚠️ تحديث المطبخ لا يحتوي على id أو orderId');
      return;
    }

    const normalizedOrder = {
      ...orderData,
      id: orderId,
      orderId: orderId,
      status: status
    };

    if (isFinalKitchenStatus(status)) {
      removeKitchenOrder(orderId);
    } else {
      upsertKitchenOrder(normalizedOrder);
    }

    const activeIndex = serverActiveOrders.findIndex(
      (order) => getKitchenOrderId(order) === orderId
    );

    if (activeIndex !== -1) {
      serverActiveOrders[activeIndex] = {
        ...serverActiveOrders[activeIndex],
        ...normalizedOrder
      };
      saveActiveOrders();
    }

    io.emit('kitchen_order_updated', normalizedOrder);

    console.log(
      '🔄 تحديث طلب المطبخ:',
      orderId,
      'الحالة:',
      status
    );

    if (status === 'ready') {
      notifyOrderReady(normalizedOrder);
    }

    if (isFinalKitchenStatus(status)) {

      if (kitchenTimers[orderId]) {

        clearTimeout(kitchenTimers[orderId]);
        delete kitchenTimers[orderId];

        console.log(
          `✅ تم إيقاف مؤقت الطلب #${orderId}`
        );
      }
    }

    checkAndArchiveCompletedOrders();
  });

  // ==================== 📄 حفظ وتحديث الفواتير ==================== //

  socket.on('save_printed_invoice', (invoiceData) => {

    if (!invoiceData || typeof invoiceData !== 'object') {
      return;
    }

    const rawId = invoiceData.orderId ?? invoiceData.id;
    const normOrderId = normalizeOrderId(rawId);
    if (!normOrderId || deletedOrderIds.has(normOrderId)) return;

    const { saved, invoices } = upsertInvoiceRecord(invoiceData, {
      overwriteExisting: true
    });

    if (!saved) {
      console.error('❌ فشل حفظ أو تحديث الفاتورة:', normOrderId);
      return;
    }

    io.emit('update_admin_invoices', invoices);
    io.emit('admin_new_invoice_saved', {
      ...invoiceData,
      id: normOrderId,
      orderId: normOrderId
    });

    console.log(
      '📄 تم حفظ/تحديث الفاتورة للطلب:',
      normOrderId
    );
  });

  // ==================== 👥 جلب الموظفين والسلف والإجازات ==================== //

  socket.on('get_employees', () => {

    const emps = readJsonFile(employeesFile);
    const advs = readJsonFile(advancesFile);
    const levs = readJsonFile(leavesFile);

    socket.emit('initial_employees_data', emps);
    socket.emit('initial_advances_data', advs);
    socket.emit('initial_leaves_data', levs);

    console.log(
      `📥 طلب بيانات الموظفين والسلف والإجازات من الجهاز: ${socket.id}`
    );

    console.log(
      `👥 تم إرسال ${emps.length} موظف | 💸 ${advs.length} سلفة | 🌴 ${levs.length} إجازة`
    );
  });

  // ==================== 📊 التقرير اليومي وإغلاق الصندوق (الحذف الوحيد للطلبات) ==================== //

  socket.on('close_register_and_send_report', (reportData) => {

    if (!reportData || typeof reportData !== 'object') return;

    let invoicesUpdated = false;
    if (Array.isArray(reportData.confirmedInvoices)) {
      for (const inv of reportData.confirmedInvoices) {
        const res = upsertInvoiceRecord(inv, { overwriteExisting: true });
        if (res.changed) invoicesUpdated = true;
      }
    }
    if (invoicesUpdated) {
      io.emit('update_admin_invoices', readJsonFile(invoicesFile));
    }

    let reports = readJsonFile(reportsFile);

    reports.push({
      ...reportData,
      closedAt: getLocalDateTimeString()
    });

    const saved = writeJsonFile(reportsFile, reports);

    if (!saved) {
      console.error('❌ فشل حفظ التقرير اليومي');
      return;
    }

    setRegisterCloseTimestamp(Date.now());

    Object.keys(kitchenTimers).forEach((id) => {
      clearTimeout(kitchenTimers[id]);
      delete kitchenTimers[id];
    });
    readyNotifiedOrders.clear();

    serverActiveOrders = [];
    saveActiveOrders();

    kitchenOrders = [];
    saveKitchenOrders();

    io.emit('initial_orders', []);
    io.emit('initial_kitchen_orders', []);
    io.emit('admin_daily_report_received', reportData);

    console.log(
      '📊 تم حفظ التقرير المالي اليومي وتفريغ الذاكرة والطلبات لبداية يوم عمل جديد بنجاح 🚀'
    );
  });

  // ==================== 🚨 إلغاء الطلب من الكاشير ==================== //

  socket.on('cancel_order_to_admin', (cancelData) => {

    if (!cancelData || typeof cancelData !== 'object') return;

    const orderId = normalizeOrderId(
      cancelData.orderId ?? cancelData.id
    );

    if (!orderId) return;

    const cancelKey = `cancel_${orderId}`;
    if (recentProcessedEvents.has(cancelKey)) return;
    recentProcessedEvents.add(cancelKey);
    setTimeout(() => recentProcessedEvents.delete(cancelKey), 1500);

    markOrderAsDeleted(orderId);

    const existingOrder = serverActiveOrders.find(
      (o) => getKitchenOrderId(o) === orderId
    );

    const reasonText = String(
      cancelData.cancellationReason ?? cancelData.reason ?? 'سبب غير محدد'
    );

    const rawAmount =
      cancelData.totalAmount ??
      cancelData.totalPrice ??
      existingOrder?.totalAmount ??
      existingOrder?.totalPrice ??
      0;

    const parsedAmount = Number(rawAmount);

    const normalizedCancelPayload = {
      orderId: orderId,
      id: orderId,
      tableNumber: String(cancelData.tableNumber ?? existingOrder?.tableNumber ?? '1'),
      cancellationReason: reasonText,
      reason: reasonText,
      totalAmount: Number.isFinite(parsedAmount) ? parsedAmount : 0,
      cancelledAt: getLocalDateTimeString()
    };

    let invoices = readJsonFile(invoicesFile);

    invoices = invoices.filter(
      (inv) => normalizeOrderId(inv.orderId ?? inv.id) !== orderId
    );

    writeJsonFile(invoicesFile, invoices);

    let cancelledOrders = readJsonFile(cancelledFile);

    const exists = cancelledOrders.some(
      (ord) => normalizeOrderId(ord.orderId ?? ord.id) === orderId
    );

    if (!exists) {
      cancelledOrders.unshift(normalizedCancelPayload);
      writeJsonFile(cancelledFile, cancelledOrders);
    }

    serverActiveOrders = serverActiveOrders.filter(
      (o) => getKitchenOrderId(o) !== orderId
    );
    saveActiveOrders();

    removeKitchenOrder(orderId);

    if (kitchenTimers[orderId]) {

      clearTimeout(kitchenTimers[orderId]);
      delete kitchenTimers[orderId];
    }

    const kitchenCancellationUpdate = {
      ...normalizedCancelPayload,
      status: 'cancelled'
    };

    io.emit('kitchen_order_updated', kitchenCancellationUpdate);

    io.emit('admin_order_cancelled', normalizedCancelPayload);

    io.emit('update_admin_invoices', invoices);

    io.emit('order_cancelled_by_cashier', normalizedCancelPayload);

    io.emit('order_removed_broadcast', { orderId: orderId });

    console.log(
      `🚨 تم إلغاء الطلب #${orderId} وحذفه بناءً على طلب الكاشير. السبب: ${normalizedCancelPayload.cancellationReason}`
    );
  });

  // ==================== 🚫 إلغاء الطلب للزبون ==================== //

  socket.on('cancel_order_to_customer', (cancelData) => {

    if (!cancelData || typeof cancelData !== 'object') return;

    io.emit('order_cancelled_by_cashier', cancelData);

    console.log(
      '🚨 تم إرسال إشعار إلغاء الطلب للزبون'
    );
  });

  // ==================== ⭐ تقييمات العملاء ==================== //

  socket.on('submit_rating', (ratingData) => {

    if (!ratingData || typeof ratingData !== 'object') return;

    let ratings = readJsonFile(ratingsFile);

    ratings.push({
      ...ratingData,
      createdAt: getLocalDateTimeString()
    });

    const saved = writeJsonFile(ratingsFile, ratings);

    if (!saved) {
      console.error('❌ فشل حفظ التقييم');
      return;
    }

    io.emit('admin_new_rating', ratingData);

    console.log(
      '⭐ تم حفظ التقييم وإرساله للمدير'
    );
  });

  // ==================== 🔴 قطع الاتصال وحماية الذاكرة من الكيلد ==================== //

  socket.on('disconnect', () => {
    socket.removeAllListeners();
  });

});

// ==================== 🚀 تشغيل السيرفر ==================== //

const PORT = process.env.PORT || 3000;

server.listen(PORT, () => {

  console.log(
    `🚀 السيرفر يعمل بنجاح على المنفذ ${PORT}`
  );

  console.log(
    `📦 عدد الطلبات النشطة المسترجعة من القرص الدائم: ${serverActiveOrders.length}`
  );

  console.log(
    `🍳 عدد طلبات المطبخ المسترجعة: ${kitchenOrders.length}`
  );

  console.log(
    `👥 عدد الموظفين المحفوظين: ${readJsonFile(employeesFile).length}`
  );

  console.log(
    `💸 عدد السلف والدفعات المحفوظة: ${readJsonFile(advancesFile).length}`
  );

  console.log(
    `🌴 عدد الإجازات المحفوظة: ${readJsonFile(leavesFile).length}`
  );

  console.log(
    '✅ ملفات الموظفين والسلف والإجازات والطلبات النشطة لن يتم تصفيرها عند إعادة تشغيل السيرفر وانقطاع التيار'
  );

  console.log('');
  console.log('================ مزامنة البيانات والرواتب ================');
  console.log('📁 ملف الموظفين:', employeesFile);
  console.log('📁 ملف السلف والدفعات:', advancesFile);
  console.log('📁 ملف الإجازات:', leavesFile);
  console.log('📁 ملف الطلبات النشطة الدائم:', activeOrdersFile);
  console.log('=========================================================');
});