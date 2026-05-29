import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { supabase } from "@/integrations/supabase/client";
const CasinoLayout = ({ children }: { children: React.ReactNode }) => <>{children}</>;

const CATEGORIES = [
  { id: "all", label: "All Blogs" },
  { id: "crypto", label: "Crypto" },
  { id: "how-to-guides", label: "How to Guides" },
  { id: "esports", label: "Esports" },
  { id: "stake-news", label: "DTX News" },
  { id: "challenges", label: "Challenges" },
  { id: "sport", label: "Sport" },
  { id: "poker", label: "Poker" },
  { id: "casino", label: "Casino" },
  { id: "other", label: "Other" },
];

interface BlogPost {
  id: string;
  title: string;
  slug: string;
  excerpt: string | null;
  category: string;
  cover_image_url: string | null;
  published_at: string | null;
  created_at: string;
}

export default function Blog() {
  const [posts, setPosts] = useState<BlogPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeCategory, setActiveCategory] = useState("all");

  useEffect(() => {
    fetchPosts();
  }, [activeCategory]);

  const fetchPosts = async () => {
    setLoading(true);
    let query = supabase
      .from("blog_posts")
      .select("id, title, slug, excerpt, category, cover_image_url, published_at, created_at")
      .eq("status", "published")
      .order("published_at", { ascending: false });

    if (activeCategory !== "all") {
      query = query.eq("category", activeCategory);
    }

    const { data } = await query.limit(50);
    setPosts(data || []);
    setLoading(false);
  };

  const formatDate = (dateStr: string | null) => {
    if (!dateStr) return "";
    return new Date(dateStr).toLocaleDateString("en-US", {
      year: "numeric",
      month: "long",
      day: "numeric",
    });
  };

  return (
    <CasinoLayout>
      <Helmet>
        <title>Blog — DreamX</title>
        <meta name="description" content="Crypto casino news, strategy guides, how-to articles and platform updates from DreamX." />
        <link rel="canonical" href="https://dreamcoin74.com/blog" />
        <meta property="og:title" content="Blog — DreamX" />
        <meta property="og:description" content="Crypto casino news, strategy guides, how-to articles and platform updates." />
        <meta property="og:url" content="https://dreamcoin74.com/blog" />
        <meta property="og:type" content="website" />
      </Helmet>
      <div className="min-h-screen" style={{ background: "#0a0a1a" }}>
        {/* Hero Banner */}
        <div className="relative w-full h-48 md:h-64 overflow-hidden">
          <div className="absolute inset-0 bg-gradient-to-r from-[#1a1a2e] via-[#16213e] to-[#0f3460]" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0a0a1a] via-transparent to-transparent" />
          <div className="relative z-10 flex flex-col items-center justify-center h-full">
            <h1 className="text-3xl md:text-5xl font-bold text-white tracking-tight">Blog</h1>
            <p className="text-white/50 text-sm mt-2">Latest news, guides & updates</p>
          </div>
        </div>

        {/* Category Tabs */}
        <div className="max-w-7xl mx-auto px-4 mt-6">
          <div className="flex gap-2 overflow-x-auto pb-3 scrollbar-hide">
            {CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                onClick={() => setActiveCategory(cat.id)}
                className={`whitespace-nowrap px-4 py-2 rounded-full text-xs font-medium transition-all ${
                  activeCategory === cat.id
                    ? "casino-gold-gradient text-black shadow-md"
                    : "bg-white/[0.06] text-white/50 hover:text-white/80 hover:bg-white/[0.1]"
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>
        </div>

        {/* Blog Grid */}
        <div className="max-w-7xl mx-auto px-4 py-8">
          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {[...Array(6)].map((_, i) => (
                <div key={i} className="rounded-xl overflow-hidden bg-white/[0.04] animate-pulse">
                  <div className="h-48 bg-white/[0.06]" />
                  <div className="p-5 space-y-3">
                    <div className="h-5 bg-white/[0.06] rounded w-3/4" />
                    <div className="h-3 bg-white/[0.04] rounded w-full" />
                    <div className="h-3 bg-white/[0.04] rounded w-1/2" />
                  </div>
                </div>
              ))}
            </div>
          ) : posts.length === 0 ? (
            <div className="text-center py-20">
              <p className="text-white/30 text-lg">No blog posts found</p>
              <p className="text-white/15 text-sm mt-1">Check back later for new content</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {posts.map((post, idx) => (
                <Link
                  key={post.id}
                  to={`/blog/${post.slug}`}
                  className={`group rounded-xl overflow-hidden border border-white/[0.06] hover:border-white/[0.12] transition-all duration-300 hover:-translate-y-1 hover:shadow-xl ${
                    idx === 0 ? "md:col-span-2 lg:col-span-2" : ""
                  }`}
                  style={{ background: "#0f0f1f" }}
                >
                  <div className={`relative overflow-hidden ${idx === 0 ? "h-56 md:h-72" : "h-48"}`}>
                    {post.cover_image_url ? (
                      <img
                        src={post.cover_image_url}
                        alt={post.title}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                        loading="lazy"
                      />
                    ) : (
                      <div className="w-full h-full bg-gradient-to-br from-[#1a1a3e] to-[#0f3460] flex items-center justify-center">
                        <span className="text-4xl opacity-20">📝</span>
                      </div>
                    )}
                    <div className="absolute top-3 left-3">
                      <span className="px-2.5 py-1 rounded-full text-[10px] font-semibold uppercase tracking-wider bg-black/60 text-white/70 backdrop-blur-sm">
                        {CATEGORIES.find((c) => c.id === post.category)?.label || post.category}
                      </span>
                    </div>
                  </div>
                  <div className="p-5">
                    <h3 className={`font-bold text-white group-hover:text-amber-400 transition-colors line-clamp-2 ${
                      idx === 0 ? "text-lg md:text-xl" : "text-sm"
                    }`}>
                      {post.title}
                    </h3>
                    {post.excerpt && (
                      <p className="text-white/40 text-xs mt-2 line-clamp-2">{post.excerpt}</p>
                    )}
                    <p className="text-white/20 text-[10px] mt-3 uppercase tracking-wider">
                      Published at {formatDate(post.published_at || post.created_at)}
                    </p>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>
    </CasinoLayout>
  );
}
