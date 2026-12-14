import { useState, useEffect, useRef } from 'react';
import { X, Loader2, ImagePlus, Trash2, Plus } from 'lucide-react';
import { apiClient } from '@/lib/api-client';
import { getCategories } from '@/features/products/services/CategoryService';
import type { Category } from '@/core/types';
import { BANNER_THEMES, DEFAULT_BANNER_THEME, themeGradient, type BannerThemeKey } from './bannerThemes';

interface Product {
  id: string;
  name: string;
  reference: string;
  status?: 'ACTIVE' | 'HIDDEN' | 'ARCHIVED';
}

/** Un cadeau : produit du catalogue (productId) ou nom libre (productName) */
interface GiftRow {
  productId: string;
  productName: string;
  quantity: number;
}

const EMPTY_GIFT: GiftRow = { productId: '', productName: '', quantity: 1 };

interface PromotionFormData {
  title: string;
  description: string;
  type: 'PERCENTAGE' | 'FIXED_AMOUNT' | 'FREE_DELIVERY' | 'FREE_PRODUCT';
  value: number;
  code: string;
  minAmount?: number;
  maxDiscount?: number;
  productIds: string[];
  categoryIds: string[];
  gifts: GiftRow[];
  minQuantity?: number;
  maxAccountAgeDays?: number;
  oncePerCustomer: boolean;
  startDate: string;
  endDate: string;
  isActive: boolean;
  usageLimit?: number;
  imageUrl?: string;
  bannerTheme: BannerThemeKey;
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  editData?: any;
}

// Hors du composant : reconstruit le formulaire à chaque ouverture
// (le modal reste monté, useState ne se réinitialise pas tout seul)
const buildInitialForm = (editData?: any): PromotionFormData => ({
  title: editData?.title || '',
  description: editData?.description || '',
  type: editData?.type || 'PERCENTAGE',
  value: editData?.value || 10,
  code: editData?.code || '',
  minAmount: editData?.minAmount || undefined,
  maxDiscount: editData?.maxDiscount || undefined,
  productIds: editData?.productIds ?? (editData?.productId ? [editData.productId] : []),
  categoryIds: editData?.categoryIds ?? (editData?.categoryId ? [editData.categoryId] : []),
  gifts: editData?.freeProducts?.length
    ? editData.freeProducts.map((g: { productId: string | null; name: string; quantity: number }) => ({
        productId: g.productId ?? '',
        productName: g.productId ? '' : g.name,
        quantity: g.quantity,
      }))
    : [{ ...EMPTY_GIFT }],
  minQuantity: editData?.minQuantity || undefined,
  maxAccountAgeDays: editData?.maxAccountAgeDays || undefined,
  oncePerCustomer: editData?.oncePerCustomer ?? false,
  startDate: editData?.startDate?.split('T')[0] || new Date().toISOString().split('T')[0],
  endDate: editData?.endDate?.split('T')[0] || '',
  isActive: editData?.isActive ?? true,
  usageLimit: editData?.usageLimit || undefined,
  imageUrl: editData?.imageUrl || undefined,
  bannerTheme: editData?.bannerTheme || DEFAULT_BANNER_THEME,
});

export default function PromotionFormModal({ isOpen, onClose, onSuccess, editData }: Props) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loadingTargets, setLoadingTargets] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [productSearch, setProductSearch] = useState('');
  const [giftSearch, setGiftSearch] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [form, setForm] = useState<PromotionFormData>(() => buildInitialForm(editData));

  // Réinitialise le formulaire à chaque ouverture du modal
  // (sinon l'édition affiche les valeurs du premier montage = vides)
  useEffect(() => {
    if (isOpen) setForm(buildInitialForm(editData));
  }, [isOpen, editData]);

  // Load products + categories once (produits cibles, produit offert, catégories)
  useEffect(() => {
    if (!isOpen) return;
    setLoadingTargets(true);

    // pageSize plafonné à 100 côté backend : on pagine pour tout récupérer
    const fetchAllProducts = async (): Promise<Product[]> => {
      const first = await apiClient.get<{ data: Product[]; totalPages: number }>(
        '/products/admin?pageSize=100&page=1',
      );
      const items = first.data.data || [];
      for (let page = 2; page <= (first.data.totalPages || 1); page++) {
        const res = await apiClient.get<{ data: Product[] }>(
          `/products/admin?pageSize=100&page=${page}`,
        );
        items.push(...(res.data.data || []));
      }
      return items;
    };

    Promise.all([
      fetchAllProducts().then(setProducts),
      getCategories(false).then(setCategories).catch(console.error),
    ])
      .catch(console.error)
      .finally(() => setLoadingTargets(false));
  }, [isOpen]);

  const toggleInList = (list: string[], id: string) =>
    list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

  const filterProducts = (query: string) =>
    products.filter(
      (p) =>
        !query ||
        p.name.toLowerCase().includes(query.toLowerCase()) ||
        p.reference.toLowerCase().includes(query.toLowerCase()),
    );

  const filteredProducts = filterProducts(productSearch);
  const giftFiltered = filterProducts(giftSearch);
  // Le produit déjà choisi sur une ligne reste visible même s'il ne matche pas la recherche
  const giftOptionsFor = (row: GiftRow) => {
    const selected = products.find((p) => p.id === row.productId);
    return selected && !giftFiltered.includes(selected) ? [selected, ...giftFiltered] : giftFiltered;
  };

  const updateGift = (index: number, patch: Partial<GiftRow>) =>
    setForm((prev) => ({
      ...prev,
      gifts: prev.gifts.map((g, i) => (i === index ? { ...g, ...patch } : g)),
    }));

  /** Envoie l'image vers Cloudinary et stocke l'URL retournée. */
  const handleImageSelected = async (file: File) => {
    setError(null);
    setUploadingImage(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const { data } = await apiClient.upload<{ data: { secureUrl: string; url: string } }>(
        '/upload/promotions',
        formData,
      );
      setForm((prev) => ({ ...prev, imageUrl: data.data.secureUrl || data.data.url }));
    } catch (err: any) {
      setError(err.message || "Échec de l'envoi de l'image");
    } finally {
      setUploadingImage(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const statusBadge = (status?: Product['status']) => {
    if (status === 'HIDDEN') return ' — promo';
    if (status === 'ARCHIVED') return ' — archivé';
    return '';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    // Validation for FREE_PRODUCT
    const gifts = form.gifts.filter((g) => g.productId || g.productName.trim());
    if (form.type === 'FREE_PRODUCT') {
      if (gifts.length === 0) {
        setError('Ajoutez au moins un produit offert (produit du catalogue ou nom libre)');
        return;
      }
      if (gifts.some((g) => !g.quantity || g.quantity < 1)) {
        setError('Chaque produit offert doit avoir une quantité d\'au moins 1');
        return;
      }
      if (!form.minQuantity && !form.minAmount) {
        setError('Définissez ce qui déclenche l\'offre : une quantité minimum ou un montant minimum d\'achat');
        return;
      }
    }

    // Sans dégradé, l'image devient le seul contenu de la bannière
    if (form.bannerTheme === 'NONE' && !form.imageUrl) {
      setError('Sans dégradé, une image est requise : elle couvrira toute la bannière.');
      return;
    }

    setLoading(true);

    try {
      const payload = {
        ...form,
        gifts: undefined, // état interne du formulaire, remplacé par freeProducts
        value: form.type === 'FREE_PRODUCT' ? 0 : Number(form.value),
        minAmount: form.minAmount ? Number(form.minAmount) : undefined,
        maxDiscount: form.maxDiscount ? Number(form.maxDiscount) : undefined,
        productIds: form.productIds,
        categoryIds: form.categoryIds,
        freeProducts: form.type === 'FREE_PRODUCT'
          ? gifts.map((g) => ({
              productId: g.productId || undefined,
              productName: g.productId ? undefined : g.productName.trim(),
              quantity: Number(g.quantity),
            }))
          : undefined,
        minQuantity: form.type === 'FREE_PRODUCT' && form.minQuantity ? Number(form.minQuantity) : undefined,
        // null (et non undefined) pour pouvoir retirer la condition en édition
        maxAccountAgeDays: form.maxAccountAgeDays ? Number(form.maxAccountAgeDays) : null,
        oncePerCustomer: form.oncePerCustomer,
        usageLimit: form.usageLimit ? Number(form.usageLimit) : undefined,
        startDate: new Date(form.startDate).toISOString(),
        endDate: new Date(form.endDate).toISOString(),
        // null (et non undefined) pour permettre de retirer l'image en édition
        imageUrl: form.imageUrl || null,
        bannerTheme: form.bannerTheme,
        // Chaîne vide → null : promo automatique, aucune saisie requise côté client
        code: form.code.trim() || null,
      };

      if (editData?.id) {
        await apiClient.patch(`/promotions/${editData.id}`, payload);
      } else {
        await apiClient.post('/promotions', payload);
      }

      onSuccess();
      onClose();
    } catch (err: any) {
      setError(err.message || 'Erreur lors de la sauvegarde');
    } finally {
      setLoading(false);
    }
  };

  const generateCode = () => {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    let code = 'PROMO';
    for (let i = 0; i < 6; i++) {
      code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    setForm({ ...form, code });
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div className="relative bg-white rounded-xl shadow-xl w-full max-w-lg max-h-[90vh] overflow-y-auto m-4">
        <div className="sticky top-0 bg-white border-b border-gray-100 px-6 py-4 flex items-center justify-between">
          <h2 className="text-lg font-bold text-gray-900">
            {editData ? 'Modifier la promotion' : 'Nouvelle promotion'}
          </h2>
          <button onClick={onClose} className="p-2 hover:bg-gray-100 rounded-lg">
            <X size={20} className="text-gray-500" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-red-700 text-sm">
              {error}
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Titre *</label>
            <input
              type="text"
              required
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              className="w-full px-3 py-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-[#FF8C00] focus:border-[#FF8C00] outline-none"
              placeholder="Ex: Soldes d'été -20%"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Description</label>
            <textarea
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="w-full px-3 py-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-[#FF8C00] focus:border-[#FF8C00] outline-none"
              rows={2}
              placeholder="Description de la promotion..."
            />
          </div>

          {/* Apparence de la bannière affichée dans le carrousel de l'app */}
          <div className="p-4 bg-gray-50 border border-gray-200 rounded-lg space-y-3">
            <h4 className="font-semibold text-gray-900">🎨 Bannière dans l'app</h4>
            <p className="text-xs text-gray-500">
              Choisissez un dégradé, ou « Aucun » pour que l'image couvre toute la
              bannière (affiche d'événement). Sans image, la bannière affiche
              uniquement le dégradé.
            </p>

            {/* Aperçu fidèle au rendu de l'app */}
            <div
              className="relative h-32 rounded-xl overflow-hidden flex flex-col justify-between p-4"
              style={{ background: themeGradient(form.bannerTheme) }}
            >
              {form.bannerTheme === 'NONE' ? (
                form.imageUrl ? (
                  <img
                    src={form.imageUrl}
                    alt=""
                    className="absolute inset-0 h-full w-full object-cover"
                  />
                ) : (
                  <p className="relative m-auto px-4 text-center text-xs text-gray-500">
                    Sans dégradé, l'image couvre toute la bannière — choisissez
                    une image ci-dessous.
                  </p>
                )
              ) : (
                <>
                  {form.imageUrl && (
                    <img
                      src={form.imageUrl}
                      alt=""
                      className="absolute right-0 top-0 h-full w-36 object-cover"
                      style={{
                        maskImage: 'linear-gradient(to right, transparent, black 45%)',
                        WebkitMaskImage: 'linear-gradient(to right, transparent, black 45%)',
                      }}
                    />
                  )}
                  <div className="relative">
                    <span className="inline-block px-2 py-0.5 rounded bg-white/25 text-[10px] font-bold text-white tracking-wide">
                      {form.type === 'PERCENTAGE'
                        ? `-${form.value || 0}%`
                        : form.type === 'FIXED_AMOUNT'
                          ? `-${form.value || 0} F`
                          : form.type === 'FREE_DELIVERY'
                            ? 'LIVRAISON GRATUITE'
                            : 'PRODUIT OFFERT'}
                    </span>
                    <p className="mt-1.5 text-white font-extrabold leading-tight line-clamp-2">
                      {form.title || 'Titre de la promotion'}
                    </p>
                  </div>
                  <span className="relative self-start px-3 py-1.5 bg-white rounded-lg text-xs font-bold text-gray-900">
                    En profiter
                  </span>
                </>
              )}
            </div>

            {/* Préréglages de dégradé */}
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1.5">Dégradé</label>
              <div className="flex flex-wrap gap-2">
                {BANNER_THEMES.map((theme) => (
                  <button
                    key={theme.key}
                    type="button"
                    title={theme.label}
                    onClick={() => setForm({ ...form, bannerTheme: theme.key })}
                    className={`w-9 h-9 rounded-lg transition ring-offset-2 ${
                      form.bannerTheme === theme.key ? 'ring-2 ring-gray-900' : 'hover:scale-105'
                    }`}
                    style={{ background: themeGradient(theme.key) }}
                  />
                ))}
              </div>
            </div>

            {/* Image optionnelle — requise sans dégradé */}
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1.5">
                Image {form.bannerTheme === 'NONE' ? '*' : '(optionnelle)'}
              </label>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleImageSelected(file);
                }}
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={uploadingImage}
                  onClick={() => fileInputRef.current?.click()}
                  className="flex items-center gap-2 px-3 py-2 text-sm border border-gray-200 rounded-lg bg-white hover:bg-gray-50 disabled:opacity-50"
                >
                  {uploadingImage ? (
                    <Loader2 size={16} className="animate-spin" />
                  ) : (
                    <ImagePlus size={16} />
                  )}
                  {uploadingImage ? 'Envoi...' : form.imageUrl ? 'Remplacer' : 'Choisir une image'}
                </button>
                {form.imageUrl && (
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, imageUrl: undefined })}
                    className="flex items-center gap-1.5 px-3 py-2 text-sm text-red-600 border border-red-200 rounded-lg hover:bg-red-50"
                  >
                    <Trash2 size={16} /> Retirer
                  </button>
                )}
              </div>
              <p className="mt-1 text-xs text-gray-400">
                JPG, PNG ou WebP — 10 MB max
                {form.bannerTheme === 'NONE' && ' — format paysage recommandé (≈1080×516 px)'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Type *</label>
              <select
                value={form.type}
                onChange={(e) => setForm({ ...form, type: e.target.value as any })}
                className="w-full px-3 py-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-[#FF8C00] focus:border-[#FF8C00] outline-none"
              >
                <option value="PERCENTAGE">Pourcentage (%)</option>
                <option value="FIXED_AMOUNT">Montant fixe (FCFA)</option>
                <option value="FREE_DELIVERY">Livraison gratuite</option>
                <option value="FREE_PRODUCT">🎁 Produit offert</option>
              </select>
            </div>

            {(form.type === 'PERCENTAGE' || form.type === 'FIXED_AMOUNT') && (
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Valeur * {form.type === 'PERCENTAGE' ? '(%)' : '(FCFA)'}
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  max={form.type === 'PERCENTAGE' ? 100 : undefined}
                  value={form.value}
                  onChange={(e) => setForm({ ...form, value: Number(e.target.value) })}
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-[#FF8C00] focus:border-[#FF8C00] outline-none"
                />
              </div>
            )}
          </div>

          {/* Ciblage : produits / catégories concernés (vide = toute la commande) */}
          <div className="p-4 bg-blue-50/60 border border-blue-100 rounded-lg space-y-3">
            <h4 className="font-semibold text-blue-900">🎯 Produits concernés</h4>
            <p className="text-xs text-blue-700">
              La promotion s'applique uniquement aux produits/catégories cochés.
              Laissez vide pour l'appliquer à toute la commande.
            </p>

            {loadingTargets ? (
              <div className="flex items-center gap-2 text-gray-500 text-sm">
                <Loader2 size={16} className="animate-spin" /> Chargement...
              </div>
            ) : (
              <>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Produits ({form.productIds.length} sélectionné{form.productIds.length > 1 ? 's' : ''})
                  </label>
                  <input
                    type="text"
                    value={productSearch}
                    onChange={(e) => setProductSearch(e.target.value)}
                    placeholder="Rechercher par nom ou référence..."
                    className="w-full mb-1.5 px-3 py-1.5 text-sm border border-gray-200 rounded-lg focus:ring-2 focus:ring-[#FF8C00] focus:border-[#FF8C00] outline-none"
                  />
                  <div className="max-h-36 overflow-y-auto border border-gray-200 rounded-lg bg-white divide-y divide-gray-50">
                    {filteredProducts.length === 0 && (
                      <p className="px-3 py-2 text-sm text-gray-400">
                        {products.length === 0 ? 'Aucun produit' : 'Aucun résultat'}
                      </p>
                    )}
                    {filteredProducts.map((p) => (
                      <label key={p.id} className="flex items-center gap-2 px-3 py-2 hover:bg-orange-50/50 cursor-pointer text-sm">
                        <input
                          type="checkbox"
                          checked={form.productIds.includes(p.id)}
                          onChange={() => setForm({ ...form, productIds: toggleInList(form.productIds, p.id) })}
                          className="w-4 h-4 rounded border-gray-300 text-[#FF8C00] focus:ring-[#FF8C00]"
                        />
                        <span className="flex-1 truncate">
                          {p.name} <span className="text-gray-400">({p.reference})</span>
                          <span className="text-orange-600 text-xs">{statusBadge(p.status)}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Catégories ({form.categoryIds.length} sélectionnée{form.categoryIds.length > 1 ? 's' : ''})
                  </label>
                  <div className="max-h-28 overflow-y-auto border border-gray-200 rounded-lg bg-white divide-y divide-gray-50">
                    {categories.length === 0 && (
                      <p className="px-3 py-2 text-sm text-gray-400">Aucune catégorie</p>
                    )}
                    {categories.map((c) => (
                      <label key={c.id} className="flex items-center gap-2 px-3 py-2 hover:bg-orange-50/50 cursor-pointer text-sm">
                        <input
                          type="checkbox"
                          checked={form.categoryIds.includes(c.id)}
                          onChange={() => setForm({ ...form, categoryIds: toggleInList(form.categoryIds, c.id) })}
                          className="w-4 h-4 rounded border-gray-300 text-[#FF8C00] focus:ring-[#FF8C00]"
                        />
                        <span className="flex-1 truncate">{c.label}</span>
                      </label>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>

          {/* FREE_PRODUCT specific fields */}
          {form.type === 'FREE_PRODUCT' && (
            <div className="p-4 bg-orange-50 border border-orange-200 rounded-lg space-y-4">
              <h4 className="font-semibold text-orange-800 flex items-center gap-2">
                🎁 Produits offerts
              </h4>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Produits à offrir * ({form.gifts.length})
                </label>
                {loadingTargets ? (
                  <div className="flex items-center gap-2 text-gray-500 text-sm">
                    <Loader2 size={16} className="animate-spin" /> Chargement des produits...
                  </div>
                ) : (
                  <div className="space-y-2">
                    <input
                      type="text"
                      value={giftSearch}
                      onChange={(e) => setGiftSearch(e.target.value)}
                      placeholder="Rechercher un produit par nom ou référence..."
                      className="w-full px-3 py-1.5 text-sm border border-gray-200 rounded-lg bg-white focus:ring-2 focus:ring-[#FF8C00] focus:border-[#FF8C00] outline-none"
                    />
                    {form.gifts.map((gift, index) => (
                      <div key={index} className="p-3 bg-white border border-orange-100 rounded-lg space-y-2">
                        <div className="flex items-center gap-2">
                          <select
                            value={gift.productId}
                            onChange={(e) => updateGift(index, { productId: e.target.value })}
                            className="flex-1 min-w-0 px-3 py-2 text-sm border border-gray-200 rounded-lg focus:ring-2 focus:ring-[#FF8C00] focus:border-[#FF8C00] outline-none"
                          >
                            <option value="">— Hors catalogue (saisir le nom) —</option>
                            {giftOptionsFor(gift).map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name} ({p.reference}){p.status && p.status !== 'ACTIVE' ? ' — hors vente' : ''}
                              </option>
                            ))}
                          </select>
                          <input
                            type="number"
                            min={1}
                            value={gift.quantity || ''}
                            onChange={(e) => updateGift(index, { quantity: Number(e.target.value) })}
                            title="Quantité offerte"
                            className="w-24 px-3 py-2 text-sm border border-gray-200 rounded-lg focus:ring-2 focus:ring-[#FF8C00] focus:border-[#FF8C00] outline-none"
                            placeholder="Qté"
                          />
                          {form.gifts.length > 1 && (
                            <button
                              type="button"
                              onClick={() => setForm((prev) => ({ ...prev, gifts: prev.gifts.filter((_, i) => i !== index) }))}
                              title="Retirer ce produit offert"
                              className="p-2 text-red-600 border border-red-200 rounded-lg hover:bg-red-50"
                            >
                              <Trash2 size={16} />
                            </button>
                          )}
                        </div>
                        {!gift.productId && (
                          <input
                            type="text"
                            value={gift.productName}
                            onChange={(e) => updateGift(index, { productName: e.target.value })}
                            className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg focus:ring-2 focus:ring-[#FF8C00] focus:border-[#FF8C00] outline-none"
                            placeholder="Nom du produit offert (ex : Casquette BRIQUES.STORE)"
                          />
                        )}
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() => setForm((prev) => ({ ...prev, gifts: [...prev.gifts, { ...EMPTY_GIFT }] }))}
                      className="flex items-center gap-2 px-3 py-2 text-sm font-medium text-[#FF8C00] border border-dashed border-[#FF8C00] rounded-lg hover:bg-orange-100/50"
                    >
                      <Plus size={16} /> Ajouter un produit offert
                    </button>
                  </div>
                )}
                <p className="text-xs text-gray-500 mt-1">
                  Tous les produits de la liste sont offerts ensemble. Les produits hors catalogue
                  n&apos;apparaissent pas sur le bon de livraison : préférez un produit du catalogue.
                </p>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Qté min. pour déclencher</label>
                <input
                  type="number"
                  min={1}
                  value={form.minQuantity || ''}
                  onChange={(e) => setForm({ ...form, minQuantity: e.target.value ? Number(e.target.value) : undefined })}
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-[#FF8C00] focus:border-[#FF8C00] outline-none"
                  placeholder="Ex: 250 (optionnel si un montant minimum est défini)"
                />
                <p className="text-xs text-gray-500 mt-1">
                  Déclencheur : une quantité minimum ici, et/ou un « Montant min. » plus bas
                  (ex : achat de plus de 1 500 000 F).
                </p>
              </div>
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Code promo (optionnel)</label>
            <div className="flex gap-2">
              <input
                type="text"
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
                className="flex-1 px-3 py-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-[#FF8C00] focus:border-[#FF8C00] outline-none font-mono"
                placeholder="CODE2024"
              />
              <button
                type="button"
                onClick={generateCode}
                className="px-3 py-2 bg-gray-100 hover:bg-gray-200 rounded-lg text-sm font-medium text-gray-700"
              >
                Générer
              </button>
            </div>
            <p className="text-xs text-gray-500 mt-1">
              Laissez vide : la réduction s'applique automatiquement pour tous les clients.
              Avec un code, seuls les clients qui le saisissent au panier en profitent
              (offres privées, codes influenceurs...).
            </p>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Date début *</label>
              <input
                type="date"
                required
                value={form.startDate}
                onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                className="w-full px-3 py-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-[#FF8C00] focus:border-[#FF8C00] outline-none"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Date fin *</label>
              <input
                type="date"
                required
                value={form.endDate}
                onChange={(e) => setForm({ ...form, endDate: e.target.value })}
                className="w-full px-3 py-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-[#FF8C00] focus:border-[#FF8C00] outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Montant min. (FCFA)</label>
              <input
                type="number"
                min={0}
                value={form.minAmount || ''}
                onChange={(e) => setForm({ ...form, minAmount: e.target.value ? Number(e.target.value) : undefined })}
                className="w-full px-3 py-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-[#FF8C00] focus:border-[#FF8C00] outline-none"
                placeholder="Optionnel"
              />
            </div>
            {form.type === 'PERCENTAGE' && (
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Réduction max. (FCFA)</label>
                <input
                  type="number"
                  min={0}
                  value={form.maxDiscount || ''}
                  onChange={(e) => setForm({ ...form, maxDiscount: e.target.value ? Number(e.target.value) : undefined })}
                  className="w-full px-3 py-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-[#FF8C00] focus:border-[#FF8C00] outline-none"
                  placeholder="Optionnel"
                />
              </div>
            )}
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Réservée aux nouveaux clients
            </label>
            <div className="flex items-center gap-2">
              <span className="text-sm text-gray-600">Inscrits depuis moins de</span>
              <input
                type="number"
                min={1}
                value={form.maxAccountAgeDays || ''}
                onChange={(e) => setForm({ ...form, maxAccountAgeDays: e.target.value ? Number(e.target.value) : undefined })}
                className="w-24 px-3 py-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-[#FF8C00] focus:border-[#FF8C00] outline-none"
                placeholder="—"
              />
              <span className="text-sm text-gray-600">jours</span>
            </div>
            <p className="text-xs text-gray-500 mt-1">
              Laissez vide : l&apos;offre est ouverte à tous les clients.
            </p>
            <label className="flex items-center gap-2 mt-3 cursor-pointer">
              <input
                type="checkbox"
                checked={form.oncePerCustomer}
                onChange={(e) => setForm({ ...form, oncePerCustomer: e.target.checked })}
                className="w-4 h-4 rounded border-gray-300 text-[#FF8C00] focus:ring-[#FF8C00]"
              />
              <span className="text-sm font-medium text-gray-700">Une seule fois par client</span>
            </label>
            <p className="text-xs text-gray-500 mt-1">
              Ex : pack de bienvenue — le client ne reçoit l&apos;offre qu&apos;à sa première commande éligible.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Limite d'utilisation</label>
              <input
                type="number"
                min={1}
                value={form.usageLimit || ''}
                onChange={(e) => setForm({ ...form, usageLimit: e.target.value ? Number(e.target.value) : undefined })}
                className="w-full px-3 py-2 border border-gray-200 rounded-lg focus:ring-2 focus:ring-[#FF8C00] focus:border-[#FF8C00] outline-none"
                placeholder="Illimité"
              />
            </div>
            <div className="flex items-center pt-6">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                  className="w-4 h-4 rounded border-gray-300 text-[#FF8C00] focus:ring-[#FF8C00]"
                />
                <span className="text-sm font-medium text-gray-700">Activer immédiatement</span>
              </label>
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-4 border-t border-gray-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-gray-700 font-medium hover:bg-gray-100 rounded-lg"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={loading}
              className="flex items-center gap-2 px-4 py-2 bg-[#FF8C00] text-white font-semibold rounded-lg hover:bg-[#E67E00] disabled:opacity-50"
            >
              {loading && <Loader2 size={16} className="animate-spin" />}
              {editData ? 'Enregistrer' : 'Créer la promotion'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
