import Product from '../models/Product.js';

/**
 * GET /api/products — list all products belonging to the authenticated user.
 * Response shape: { count, products: [...] }
 */
export async function getAllProducts(req, res, next) {
  try {
    const products = await Product.find({ addedBy: req.user.userId }).sort({ createdAt: -1 });
    res.json({ count: products.length, products });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/products/add-product — create a product (seller only).
 */
export async function createProduct(req, res, next) {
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
}
