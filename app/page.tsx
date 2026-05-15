"use client";

import { useState, useOptimistic, useTransition, useRef, useEffect } from "react";
import { createClient } from "@/utils/supabase/client";

interface BetItem {
  id?: string;
  number: string;
  bon: number | string;
  lang: number | string;
  tod: number | string;
  created_at?: string;
}

export default function BettingPage() {
  const supabase = createClient();
  const [isPending, startTransition] = useTransition();
  const inputTableRef = useRef<HTMLDivElement>(null);

  const emptyRow = () => ({ number: "", bon: "", lang: "", tod: "" });

  const [inputs, setInputs] = useState<BetItem[]>(Array(100).fill(null).map(emptyRow));
  const [dbData, setDbData] = useState<BetItem[]>([]);

  // เรียงตาม number น้อยไปมาก
  const sortByNumber = (data: BetItem[]) =>
    [...data].sort((a, b) => Number(a.number) - Number(b.number));

  const [optimisticData, addOptimisticData] = useOptimistic<BetItem[], BetItem[]>(
    dbData,
    (state, newData) => {
      const merged = [...state];
      for (const newItem of newData) {
        const existingIdx = merged.findIndex((d) => d.number === newItem.number);
        if (existingIdx >= 0) {
          merged[existingIdx] = {
            ...merged[existingIdx],
            bon: Number(merged[existingIdx].bon) + Number(newItem.bon),
            lang: Number(merged[existingIdx].lang) + Number(newItem.lang),
            tod: Number(merged[existingIdx].tod) + Number(newItem.tod),
          };
        } else {
          merged.push(newItem);
        }
      }
      return sortByNumber(merged);
    }
  );

  // โหลดข้อมูลครั้งแรก
  useEffect(() => {
    const fetchInitialData = async () => {
      const { data, error } = await supabase
        .from("number")
        .select("*");

      if (!error && data) {
        setDbData(sortByNumber(data));
      }
    };
    fetchInitialData();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ย้าย focus เมื่อกด Enter (4 คอลัมน์ต่อแถว)
  const handleKeyDown = (e: React.KeyboardEvent, rowIndex: number, colIndex: number) => {
    if (e.key === "Enter") {
      e.preventDefault();
      const allInputs = inputTableRef.current?.querySelectorAll("input");
      if (allInputs) {
        const nextIndex = rowIndex * 4 + colIndex + 1;
        if (nextIndex < allInputs.length) {
          (allInputs[nextIndex] as HTMLInputElement).focus();
        } else {
          handleSubmit();
        }
      }
    }
  };

  const handleInputChange = (index: number, field: keyof BetItem, value: string) => {
    const newInputs = [...inputs];
    newInputs[index] = { ...newInputs[index], [field]: value };
    setInputs(newInputs);
  };

  const handleSubmit = async () => {
    // 1. กรองและแปลงข้อมูล
    const rawData = inputs
      .filter((item) => item.number !== "" && item.number !== null)
      .map((item) => ({
        number: String(item.number),
        bon: Number(item.bon) || 0,
        lang: Number(item.lang) || 0,
        tod: Number(item.tod) || 0,
      }));

    if (rawData.length === 0) return;

    // 2. รวมเลขซ้ำในกลุ่มเดียวกัน
    const currentBatchMerged = rawData.reduce((acc: BetItem[], curr) => {
      const existing = acc.find((item) => item.number === curr.number);
      if (existing) {
        existing.bon = Number(existing.bon) + curr.bon;
        existing.lang = Number(existing.lang) + curr.lang;
        existing.tod = Number(existing.tod) + curr.tod;
      } else {
        acc.push({ ...curr });
      }
      return acc;
    }, []);

    startTransition(async () => {
      // 3. Optimistic update ทันที
      addOptimisticData(currentBatchMerged);

      // 4. เตรียมข้อมูลส่ง Supabase — generate UUID สำหรับ record ใหม่เสมอ
      const finalDataToSync = currentBatchMerged.map((newItem) => {
        const existingInDb = dbData.find((d) => d.number === newItem.number);

        if (existingInDb && existingInDb.id) {
          // อัปเดต record เดิม
          return {
            id: existingInDb.id,
            number: newItem.number,
            bon: Number(existingInDb.bon) + Number(newItem.bon),
            lang: Number(existingInDb.lang) + Number(newItem.lang),
            tod: Number(existingInDb.tod) + Number(newItem.tod),
          };
        }

        // สร้าง record ใหม่ — generate UUID เอง (แก้ bug หลัก)
        return {
          id: crypto.randomUUID(),
          number: newItem.number,
          bon: Number(newItem.bon),
          lang: Number(newItem.lang),
          tod: Number(newItem.tod),
        };
      });
      console.log("finalDataToSync:", JSON.stringify(finalDataToSync, null, 2));

      // 5. Upsert ไป Supabase
      const { error } = await supabase
        .from("number")
        .upsert(finalDataToSync, { onConflict: "number" })
        .select();

      if (!error) {
        // 6. ดึงข้อมูลล่าสุดจาก DB แล้วเรียงตาม insertOrder
        const { data: updatedData } = await supabase
          .from("number")
          .select("*");

        if (updatedData) {
          setDbData(sortByNumber(updatedData));
        }

        // 7. เคลียร์ input และ focus กลับบรรทัดแรก
        setInputs(Array(100).fill(null).map(emptyRow));
        setTimeout(() => {
          const firstInput = inputTableRef.current?.querySelector("input");
          (firstInput as HTMLInputElement)?.focus();
        }, 50);
      } else {
        alert("เกิดข้อผิดพลาด: " + error.message);
      }
    });
  };

  const handleClearAll = async () => {
    if (!confirm("คุณแน่ใจหรือไม่ว่าต้องการล้างข้อมูลทั้งหมดในตาราง?")) return;

    startTransition(async () => {
      const { error } = await supabase
        .from("number")
        .delete()
        .neq("id", "00000000-0000-0000-0000-000000000000"); // ลบทุก row

      if (!error) {
        setDbData([]);
      } else {
        alert("ไม่สามารถล้างข้อมูลได้: " + error.message);
      }
    });
  };

  // คำนวณยอดรวม input ฝั่งซ้าย
  const inputTotalBon = inputs.reduce((a, b) => a + (Number(b.bon) || 0), 0);
  const inputTotalLang = inputs.reduce((a, b) => a + (Number(b.lang) || 0), 0);
  const inputTotalTod = inputs.reduce((a, b) => a + (Number(b.tod) || 0), 0);
  const inputTotalAll = inputTotalBon + inputTotalLang + inputTotalTod;

  // คำนวณยอดรวม DB ฝั่งขวา
  const dbTotalBon = optimisticData.reduce((a, b) => a + Number(b.bon || 0), 0);
  const dbTotalLang = optimisticData.reduce((a, b) => a + Number(b.lang || 0), 0);
  const dbTotalTod = optimisticData.reduce((a, b) => a + Number(b.tod || 0), 0);

  return (
    <div className="flex flex-col md:flex-row gap-4 p-6 bg-gray-100 min-h-screen">

      {/* ===== ตารางฝั่งซ้าย (Input) ===== */}
      <div className="flex-1 bg-white shadow-md rounded-lg overflow-hidden border border-gray-200 h-[650px] flex flex-col">

        {/* หัวตาราง */}
        <div className="bg-[#1a5f54] text-white flex">
          <div className="flex-1 p-3 border-r border-teal-700 text-center font-bold">หมายเลข</div>
          <div className="flex-[0.8] p-3 border-r border-teal-700 text-center font-bold">บน</div>
          <div className="flex-[0.8] p-3 border-r border-teal-700 text-center font-bold">ล่าง</div>
          <div className="flex-[0.8] p-3 text-center font-bold">โต๊ด</div>
        </div>

        {/* ตาราง Input (scrollable) */}
        <div className="flex-1 overflow-y-auto" ref={inputTableRef}>
          <table className="w-full text-center border-collapse table-fixed">
            <tbody>
              {inputs.map((input, idx) => (
                <tr key={idx} className="border-b">
                  <td className="p-1 border-r w-1/4">
                    <input
                      type="text"
                      className="w-full p-2 border rounded text-black font-bold focus:bg-yellow-50 outline-none"
                      value={input.number}
                      onChange={(e) => handleInputChange(idx, "number", e.target.value)}
                      onKeyDown={(e) => handleKeyDown(e, idx, 0)}
                    />
                  </td>
                  <td className="p-1 border-r w-[20%]">
                    <input
                      type="text"
                      className="w-full p-2 border rounded text-black font-bold focus:bg-yellow-50 outline-none"
                      value={input.bon}
                      onChange={(e) => handleInputChange(idx, "bon", e.target.value)}
                      onKeyDown={(e) => handleKeyDown(e, idx, 1)}
                    />
                  </td>
                  <td className="p-1 border-r w-[20%]">
                    <input
                      type="text"
                      className="w-full p-2 border rounded text-black font-bold focus:bg-yellow-50 outline-none"
                      value={input.lang}
                      onChange={(e) => handleInputChange(idx, "lang", e.target.value)}
                      onKeyDown={(e) => handleKeyDown(e, idx, 2)}
                    />
                  </td>
                  <td className="p-1 w-[20%]">
                    <input
                      type="text"
                      className="w-full p-2 border rounded text-black font-bold focus:bg-yellow-50 outline-none"
                      value={input.tod}
                      onChange={(e) => handleInputChange(idx, "tod", e.target.value)}
                      onKeyDown={(e) => handleKeyDown(e, idx, 3)}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* สรุปยอดรวม */}
        <div className="bg-gray-100 border-t-2 border-gray-300">
          <div className="flex text-center font-bold text-blue-800 bg-yellow-50">
            <div className="flex-1 p-2 border-r border-gray-300 text-gray-600 text-right pr-4">รวมชุดนี้:</div>
            <div className="flex-[0.8] p-2 border-r border-gray-300">{inputTotalBon.toLocaleString()}</div>
            <div className="flex-[0.8] p-2 border-r border-gray-300">{inputTotalLang.toLocaleString()}</div>
            <div className="flex-[0.8] p-2">{inputTotalTod.toLocaleString()}</div>
          </div>

          <div className="bg-gray-800 text-white p-3 flex justify-between items-center px-6">
            <span className="text-sm text-gray-300">ยอดรวมสุทธิที่จะส่ง:</span>
            <span className="text-xl font-bold text-yellow-400">
              {inputTotalAll.toLocaleString()}{" "}
              <span className="text-sm font-normal text-gray-300 ml-1">บาท</span>
            </span>
          </div>

          <button
            onClick={handleSubmit}
            disabled={isPending || inputTotalAll === 0}
            className="w-full bg-[#1a5f54] text-white font-bold py-4 hover:bg-[#144a41] disabled:bg-gray-400 transition uppercase tracking-wider"
          >
            {isPending ? "กำลังบันทึกข้อมูล..." : "ยืนยันการแทงชุดนี้"}
          </button>
        </div>
      </div>

      {/* ===== ตารางฝั่งขวา (แสดงผล DB) ===== */}
      <div className="flex-1 bg-white shadow-md rounded-lg overflow-hidden border border-gray-200 h-[650px] flex flex-col">

        {/* หัว + ปุ่มล้าง */}
        <div className="p-3 bg-[#1a5f54] flex justify-between items-center">
          <h2 className="font-bold text-white">รายการข้อมูลทั้งหมด</h2>
          <button
            onClick={handleClearAll}
            disabled={isPending || optimisticData.length === 0}
            className="bg-red-500 hover:bg-red-600 text-white text-xs font-bold py-2 px-4 rounded transition disabled:bg-gray-400"
          >
            ล้างข้อมูลทั้งหมด
          </button>
        </div>

        {/* หัวคอลัมน์ */}
        <div className="bg-gray-100 border-b border-gray-300 flex text-center font-bold text-xs text-gray-600">
          <div className="w-10 p-2 border-r">#</div>
          <div className="flex-1 p-2 border-r">หมายเลข</div>
          <div className="flex-1 p-2 border-r">บน</div>
          <div className="flex-1 p-2 border-r">ล่าง</div>
          <div className="flex-1 p-2">โต๊ด</div>
        </div>

        {/* รายการ (scrollable) */}
        <div className="flex-1 overflow-y-auto">
          <table className="w-full text-center border-collapse">
            <tbody>
              {optimisticData.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-8 text-gray-400 text-sm">
                    ยังไม่มีข้อมูล
                  </td>
                </tr>
              ) : (
                optimisticData.map((item, idx) => (
                  <tr key={item.id ?? idx} className="hover:bg-gray-200 border-b">
                    <td className="p-2 text-sm text-gray-400 w-10">{idx + 1}</td>
                    <td className="p-2 font-bold text-black">{item.number}</td>
                    <td className="p-2 text-black">{Number(item.bon) || 0}</td>
                    <td className="p-2 text-black">{Number(item.lang) || 0}</td>
                    <td className="p-2 text-black">{Number(item.tod) || 0}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* แถวรวมด้านล่าง */}
        <div className="border-t-2 border-gray-300 bg-gray-200 flex text-center font-bold">
          <div className="w-10 p-3"></div>
          <div className="flex-1 p-3 text-right text-gray-600 text-sm">รวม</div>
          <div className="flex-1 p-3 text-red-600">{dbTotalBon.toLocaleString()}</div>
          <div className="flex-1 p-3 text-red-600">{dbTotalLang.toLocaleString()}</div>
          <div className="flex-1 p-3 text-red-600">{dbTotalTod.toLocaleString()}</div>
        </div>
      </div>
    </div>
  );
}