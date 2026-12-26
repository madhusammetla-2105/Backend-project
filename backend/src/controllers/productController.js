const Product = require('../models/Product');

const getAllProducts = async (req, res, next) => {
  try {
    const products = await Product.find({ addedBy: req.user.userId }).sort({ createdAt: -1 });
    res.json({ count: products.length, products });
  } catch (err) {
    next(err);
  }
};

const createProduct = async (req, res, next) => {
  try {
    const { name, price, category } = req.body;
    if (!name || price == null || !category) {
      return res.status(400).json({ message: 'Name, price and category are required' });
    }

    const product = await Product.create({
      name: String(name).trim(),
      price: Number(price),
      category: String(category).trim(),
      addedBy: req.user.userId,
    });

    res.status(201).json({ message: 'Product created', product });
  } catch (err) {
    next(err);
  }
};

module.exports = { getAllProducts, createProduct };
