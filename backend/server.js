import express from "express";
import mongoose from "mongoose";
import dotenv from "dotenv";

dotenv.config();
const app = express();
app.use(express.json());

app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,PATCH,DELETE,OPTIONS");
  if (req.method === "OPTIONS") return res.sendStatus(200);
  next();
});


// -------------------- MODELS (3 collections) --------------------
const { Schema } = mongoose;

const userSchema = new Schema(
  {
    name: { type: String, required: true, unqiue: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true },
    tasks: { type: Number, default: 0 }
  },
  { timestamps: true }
);

const projectSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    ownerId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    deadline: { type: Date }
  },
  { timestamps: true }
);
projectSchema.index({ ownerId: 1, name: 1 }); // compound index

const commentSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    text: { type: String, required: true, trim: true }
  },
  { timestamps: true }
);

const taskSchema = new Schema(
  {
    title: { type: String, required: true, trim: true },
    status: { type: String, enum: ["todo", "doing", "done"], default: "todo" },
    ownerId: { type: Schema.Types.ObjectId, ref: "User", required: true },
    deadline: { type: Date },
    comments: [commentSchema]
  },
  { timestamps: true }
);
taskSchema.index({ ownerId: 1, status: 1 }); // filter user tasks by status


const User = mongoose.model("User", userSchema);
const Project = mongoose.model("Project", projectSchema);
const Task = mongoose.model("Task", taskSchema);

// -------------------- AUTH MIDDLEWARE --------------------


// -------------------- ROUTES (8+ endpoints) --------------------

// 1) Register
app.post("/auth/register", async (req, res) => {
  const { name, email, password } = req.body;
  if (!name || !email || !password)
    return res.status(400).json({ message: "Missing fields" });

  const exists = await User.findOne({ email });
  if (exists)
    return res.status(409).json({ message: "Email already used" });

  const user = await User.create({ name, email, password });
  res.status(201).json({ id: user._id, name: user.name, email: user.email });
});
// 2) Login
app.post("/auth/login", async (req, res) => {
  const { email, password } = req.body;

  const user = await User.findOne({ email });
  if (!user)
    return res.status(401).json({ message: "Invalid credentials" });

  if (user.password !== password)
    return res.status(401).json({ message: "Invalid credentials" });

  res.json({
    message: "Login successful",
    userId: user._id
  });
});


// 3) Create project
app.post("/projects", async (req, res) => {
  const { name, ownerId, deadline } = req.body;
  if (!name || !ownerId) {
    return res.status(400).json({ message: "name and ownerId required" });
  }
  const project = await Project.create({
    name,
    ownerId,
    deadline: deadline ? new Date(deadline) : undefined
  });
  res.status(201).json(project);
});


// 4) List projects 
app.get("/projects", async (req, res) => {
  const { ownerId } = req.query;
  if (!ownerId) return res.status(400).json({ message: "ownerId query required" });

  const projects = await Project.find({ ownerId }).sort({ createdAt: -1 });
  res.json(projects);
});

// 5) Create task 
app.post("/tasks", async (req, res) => {
  const { title, ownerId, deadline } = req.body;
  if (!title || !ownerId) {
    return res.status(400).json({ message: "title and ownerId required" });
  }
  const task = await Task.create({
    title,
    ownerId,
    deadline: deadline ? new Date(deadline) : undefined
  });
  await User.findByIdAndUpdate(ownerId, { $inc: { tasks: 1 } });

  res.status(201).json(task);
});

// Get single task
app.get("/tasks/:id", async (req, res) => {
  const task = await Task.findById(req.params.id);
  if (!task) return res.status(404).json({ message: "Task not found" });
  res.json(task);
});


// 6) Read tasks by project 
app.get("/tasks", async (req, res) => {
  const { ownerId } = req.query;
  if (!ownerId) return res.status(400).json({ message: "ownerId query required" });

  const tasks = await Task.find({ ownerId }).sort({ createdAt: -1 });
  res.json(tasks);
});

app.patch("/tasks/:taskId/comment", async (req, res) => {
  const { taskId } = req.params;
  const { ownerId, commentId, text } = req.body;

  if (!ownerId || !commentId || !text) {
    return res.status(400).json({ message: "ownerId, commentId and text required" });
  }

  const task = await Task.findOneAndUpdate(
    { _id: taskId, ownerId, "comments._id": commentId },
    { $set: { "comments.$.text": text } }, 
    { new: true }
  );

  if (!task) return res.status(404).json({ message: "Task or comment not found" });

  res.json(task);
});


// 7) Update task  - $set, $push, $pull
app.patch("/tasks/:id", async (req, res) => {
  const { id } = req.params;
  const { ownerId, title, status, deadline, addCommentText, removeCommentId } = req.body;

  if (!ownerId) return res.status(400).json({ message: "ownerId required" });

  const update = {};
  if (title) update.$set = { ...(update.$set || {}), title };
  if (status) update.$set = { ...(update.$set || {}), status };
  if (deadline) update.$set = { ...(update.$set || {}), deadline: new Date(deadline) };

  if (addCommentText) {
    // comment userId can just be ownerId in this simple version
    update.$push = { comments: { userId: ownerId, text: addCommentText } };
  }
  if (removeCommentId) {
    update.$pull = { comments: { _id: removeCommentId } };
  }

  if (Object.keys(update).length === 0) {
    return res.status(400).json({ message: "No update fields provided" });
  }

  const task = await Task.findOneAndUpdate({ _id: id, ownerId }, update, { new: true });
  if (!task) return res.status(404).json({ message: "Task not found" });
  res.json(task);
});

app.get("/tasks-overdue", async (req, res) => {
  const { ownerId } = req.query;
  if (!ownerId) return res.status(400).json({ message: "ownerId required" });

  const tasks = await Task.find({
    ownerId,
    deadline: { $lt: new Date() },
    status: { $ne: "done" }
  });

  res.json(tasks);
});


// 8) Delete task 
app.delete("/tasks/:id", async (req, res) => {
  const { ownerId } = req.body;
  if (!ownerId) return res.status(400).json({ message: "ownerId required" });

  const deleted = await Task.findOneAndDelete({ _id: req.params.id, ownerId });
  if (!deleted) return res.status(404).json({ message: "Task not found" });

  res.json({ message: "Deleted" });
});

// 9) Aggregation endpoint: counts by status 
app.get("/analytics/user/:ownerId/status-counts", async (req, res) => {
  const ownerId = req.params.ownerId.trim();

  const result = await Task.aggregate([
    { $match: { ownerId: new mongoose.Types.ObjectId(ownerId) } },
    { $group: { _id: "$status", count: { $sum: 1 } } },
    { $project: { _id: 0, status: "$_id", count: 1 } },
    { $sort: { status: 1 } }
  ]);

  res.json(result);
});

const PORT = process.env.PORT || 3000;

mongoose
  .connect(process.env.MONGO_URI)
  .then(() => {
    console.log("MongoDB connected");
    app.listen(PORT, () => console.log(`Server running on ${PORT}`));
  })
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
