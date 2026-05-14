"use client";

import { useState, useOptimistic, useTransition, useRef } from "react";
import { createClient } from "@/utils/supabase/client";

interface BetItem {
  id?: number;
  number: number | string;
  bon: number | string;
  lang: number | string;
  tod: number | string;
  created_at?: string;
}

export default function BettingPage() {
  const supabase = createClient();
  const [isPending, startTransition] = useTransition();
  // ใช้ Ref เพื่อจัดการเรื่องการย้ายช่อง Focus
  const tableRef = useRef<HTMLTableElement>(null);

  const [inputs, setInputs] = useState<BetItem[]>(
    Array(10).fill({ number: "", bon: "", lang: "", tod: "" })
  );

  const [dbData, setDbData] = useState<BetItem[]>([]);

  const [optimisticData, addOptimisticData] = useOptimistic<BetItem[], BetItem[]>(
    dbData,
    (state, newData) => [...state, ...newData]
  );

  // ฟังก์ชันย้าย Focus เมื่อกด Enter
  const handleKeyDown = (e: React.KeyboardEvent, rowIndex: number, colIndex: number) => {
    if (e.key === "Enter") {
      e.preventDefault();
      const inputs = tableRef.current?.querySelectorAll("input");
      if (inputs) {
        // คำนวณหาลำดับถัดไปของ Input (มี 4 คอลัมน์)
        const nextIndex = rowIndex * 4 + colIndex + 1;
        if (nextIndex < inputs.length) {
          (inputs[nextIndex] as HTMLInputElement).focus();
        } else {
          // ถ้าเป็นช่องสุดท้าย ให้ไปกดปุ่มยืนยัน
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
    const rawData = inputs
      .filter((item) => item.number !== "")
      .map((item) => ({
        number: Number(item.number),
        bon: Number(item.bon) || 0,
        lang: Number(item.lang) || 0,
        tod: Number(item.tod) || 0,
      }));

    if (rawData.length === 0) return;

    // 1. รวมเลขซ้ำในกลุ่มที่พึ่งกรอก (เหมือนเดิมที่แก้ไป)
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
    }, [] as BetItem[]);

    startTransition(async () => {
      // 2. คำนวณเพื่อแสดงผลแบบ Optimistic (บวกกับ dbData เดิมที่มีอยู่)
      const nextState = [...dbData];
      currentBatchMerged.forEach(newItem => {
        const idx = nextState.findIndex(d => d.number === newItem.number);
        if (idx > -1) {
          nextState[idx] = {
            ...nextState[idx],
            bon: Number(nextState[idx].bon) + Number(newItem.bon),
            lang: Number(nextState[idx].lang) + Number(newItem.lang),
            tod: Number(nextState[idx].tod) + Number(newItem.tod),
          };
        } else {
          nextState.push(newItem);
        }
      });

      addOptimisticData(currentBatchMerged); // เพื่อให้ UI ฝั่งขวาขยับทันที

      // 3. ส่งข้อมูลไปที่ Supabase ด้วยเทคนิค Upsert (ถ้ามีเลขเดิมให้ทับ/บวก)
      // หมายเหตุ: การทำบวกในระดับ DB โดยตรงด้วย upsert ต้องใช้ RPC หรือจัดการ Logic ให้ดี
      // ในที่นี้เราจะส่งค่าที่ "บวกแล้ว" ไปทับรายการเดิมครับ
      const { data, error } = await supabase
        .from("number")
        .upsert(nextState, { onConflict: 'number' })
        .select();

      if (!error && data) {
        setDbData(nextState); // อัปเดต State จริงด้วยค่าที่รวมยอดแล้ว
        setInputs(Array(10).fill({ number: "", bon: "", lang: "", tod: "" }));
      }
    });
  };

  const handleClearAll = async () => {
    // แจ้งเตือนเพื่อความแน่ใจก่อนลบ
    if (!confirm("คุณแน่ใจหรือไม่ว่าต้องการล้างข้อมูลทั้งหมดในตาราง?")) return;

    startTransition(async () => {
      // 1. ลบใน Database (ลบทุกแถวที่ id ไม่เป็นค่าว่าง)
      const { error } = await supabase
        .from("number")
        .delete()
        .neq("number", -1); // เงื่อนไขหลอกๆ เพื่อให้ลบได้ทุกแถว (หรือใช้ .gt('id', 0) ถ้ามี id)

      if (!error) {
        // 2. ลบในหน้าจอ (State)
        setDbData([]);
        alert("ล้างข้อมูลเรียบร้อยแล้ว");
      } else {
        console.error("Error clearing data:", error.message);
        alert("ไม่สามารถล้างข้อมูลได้: " + error.message);
      }
    });
  };

  return (
    <div className="flex flex-col md:flex-row gap-4 p-6 bg-gray-100 min-h-screen">
      {/* ตารางฝั่งซ้าย */}
      <div className="flex-1 bg-white shadow-md rounded-lg overflow-hidden border border-gray-200 h-[650px] overflow-y-auto">
        <table ref={tableRef} className="w-full text-center border-collapse">
          <thead className="sticky top-0 z-10">
            <tr className="bg-[#1a5f54] text-white">
              <th className="p-3 border">หมายเลข</th>
              <th className="p-3 border">บน</th>
              <th className="p-3 border">ล่าง</th>
              <th className="p-3 border">โต๊ด</th>
            </tr>
          </thead>
          <tbody>
            {inputs.map((input, idx) => (
              <tr key={idx}>
                {(["number", "bon", "lang", "tod"] as const).map((field, colIdx) => (
                  <td key={field} className="border p-1">
                    <input
                      type="text"
                      className="w-full p-2 border rounded text-black font-bold focus:bg-yellow-50 outline-none"
                      value={input[field]}
                      onChange={(e) => handleInputChange(idx, field, e.target.value)}
                      onKeyDown={(e) => handleKeyDown(e, idx, colIdx)}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <button
          onClick={handleSubmit}
          disabled={isPending}
          className="sticky bottom-0 w-full bg-[#1a5f54] text-white font-bold py-4 hover:bg-[#144a41] disabled:bg-gray-400"
        >
          {isPending ? "กำลังบันทึก..." : "ยืนยันการแทง"}
        </button>
      </div>

      {/* ตารางแสดงผลฝั่งขวา (เหมือนเดิม) */}
      <div className="flex-1 bg-white shadow-md rounded-lg overflow-hidden border border-gray-200">
        <table className="w-full text-center border-collapse">
          <thead>
            <tr className="bg-[#1a5f54] text-white">
              <th className="p-3 border">ลำดับ</th>
              <th className="p-3 border">หมายเลข</th>
              <th className="p-3 border">บน</th>
              <th className="p-3 border">ล่าง</th>
              <th className="p-3 border">โต๊ด</th>
            </tr>
          </thead>
          <tbody>
            {optimisticData.map((item, idx) => (
              <tr key={idx} className="hover:bg-gray-50 border-b">
                <td className="p-2 text-sm text-gray-500">{idx + 1}</td>
                <td className="p-2 font-bold text-black">{item.number}</td>
                <td className="p-2 text-black">{item.bon || 0}</td>
                <td className="p-2 text-black">{item.lang || 0}</td>
                <td className="p-2 text-black">{item.tod || 0}</td>
              </tr>
            ))}
            <tr className="bg-gray-200 font-bold">
              <td colSpan={2} className="p-3 text-right">รวม</td>
              <td className="p-3 text-red-600">{optimisticData.reduce((a, b) => a + Number(b.bon || 0), 0)}</td>
              <td className="p-3 text-red-600">{optimisticData.reduce((a, b) => a + Number(b.lang || 0), 0)}</td>
              <td className="p-3 text-red-600">{optimisticData.reduce((a, b) => a + Number(b.tod || 0), 0)}</td>
            </tr>
          </tbody>
        </table>

        {/* ตารางแสดงผลฝั่งขวา */}
<div className="flex-1 bg-white shadow-md rounded-lg overflow-hidden border border-gray-200 flex flex-col">
  <div className="p-3 bg-gray-50 border-b flex justify-between items-center">
    <h2 className="font-bold text-[#1a5f54]">รายการข้อมูลทั้งหมด</h2>
    <button 
      onClick={handleClearAll}
      disabled={isPending || optimisticData.length === 0}
      className="bg-red-600 hover:bg-red-700 text-white text-xs font-bold py-2 px-4 rounded transition disabled:bg-gray-300"
    >
      ล้างข้อมูลทั้งหมด
    </button>
  </div>
  
  <div className="overflow-y-auto flex-1">
    <table className="w-full text-center border-collapse">
      {/* ... โครงสร้าง thead/tbody เดิมของคุณ ... */}
    </table>
  </div>
</div>
      </div>
    </div>
  );
}